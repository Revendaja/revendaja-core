import { CostAlerter, alertFor } from '../costs.alerts';
import { monthWindow } from '../costs.month';
import type { CostsRepository } from '../costs.repository';
import { CostsService, levelFor } from '../costs.service';
import { SourceError } from '../costs.sources';
import type { CostOverview, CostSource, Limits, ServiceId } from '../costs.types';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const NO_LIMITS: Limits = {
  total: null,
  neon: null,
  fly: null,
  upstash: null,
  s3: null,
  openai: null,
};

function source(id: ServiceId, overrides: Partial<CostSource> = {}): CostSource {
  return {
    id,
    name: id,
    kind: 'estimated',
    ttlMs: 15 * 60_000,
    isConfigured: () => true,
    measure: jest.fn().mockResolvedValue({
      spentUsd: 10,
      forecastUsd: 20,
      lines: [{ label: 'linha', usd: 10 }],
      warnings: [],
    }),
    ...overrides,
  };
}

function build(sources: CostSource[], limits: Partial<Limits> = {}) {
  let now = NOW;
  const repository = {
    getSettings: jest.fn().mockResolvedValue({ usdBrl: 5, limits: { ...NO_LIMITS, ...limits } }),
    saveSettings: jest.fn(),
    adminRecipients: jest.fn().mockResolvedValue([{ name: 'Ana', email: 'ana@exemplo.test' }]),
  };
  const service = new CostsService(sources, repository as unknown as CostsRepository, () => now);
  return { service, repository, setNow: (value: Date) => (now = value) };
}

describe('levelFor', () => {
  it.each([
    [10, 20, null, 'none'],
    [10, 50, 100, 'ok'],
    [40, 85, 100, 'attention'],
    [60, 120, 100, 'forecast'],
    [100, 200, 100, 'over'],
  ] as const)('gasto %d, previsão %d, limite %p → %s', (spent, forecast, limit, expected) => {
    expect(levelFor(spent, forecast, limit)).toBe(expected);
  });
});

describe('CostsService', () => {
  it('converte para reais e soma o total', async () => {
    const { service } = build([source('neon'), source('fly')], { neon: 80, total: 500 });
    const overview = await service.overview();

    expect(overview.services[0]).toMatchObject({
      id: 'neon',
      spentBrl: 50,
      forecastBrl: 100,
      limitBrl: 80,
      level: 'forecast',
      lines: [{ label: 'linha', brl: 50 }],
    });
    expect(overview.total).toEqual({
      spentBrl: 100,
      forecastBrl: 200,
      limitBrl: 500,
      level: 'ok',
      missing: [],
    });
    expect(overview.recipients).toEqual(['ana@exemplo.test']);
  });

  it('serviço sem chave aparece como não conectado e fica fora da soma', async () => {
    const off = source('fly', { isConfigured: () => false });
    const { service } = build([source('neon'), off]);
    const overview = await service.overview();

    expect(overview.services[1]).toMatchObject({ status: 'not_configured', spentBrl: null });
    expect(overview.total).toMatchObject({ spentBrl: 50, missing: ['fly'] });
    expect(off.measure).not.toHaveBeenCalled();
  });

  it('a falha de um provedor não derruba os outros', async () => {
    const broken = source('fly', {
      measure: jest.fn().mockRejectedValue(new SourceError('O Fly recusou o token.')),
    });
    const { service } = build([source('neon'), broken]);
    const overview = await service.overview();

    expect(overview.services[0]!.status).toBe('ok');
    expect(overview.services[1]).toMatchObject({
      status: 'error',
      error: 'O Fly recusou o token.',
    });
  });

  it('erro inesperado não mostra o texto interno na tela', async () => {
    const broken = source('fly', { measure: jest.fn().mockRejectedValue(new Error('stack feia')) });
    const { service } = build([broken]);
    expect((await service.overview()).services[0]!.error).toBe('Não deu para ler agora.');
  });

  describe('cache', () => {
    it('não pergunta de novo ao provedor dentro do prazo', async () => {
      const neon = source('neon');
      const { service } = build([neon]);
      await service.overview();
      await service.overview();
      expect(neon.measure).toHaveBeenCalledTimes(1);
    });

    it('pergunta de novo quando pedem para atualizar', async () => {
      const neon = source('neon');
      const { service } = build([neon]);
      await service.overview();
      await service.overview({ refresh: true });
      expect(neon.measure).toHaveBeenCalledTimes(2);
    });

    it('pergunta de novo depois do prazo', async () => {
      const neon = source('neon');
      const { service, setNow } = build([neon]);
      await service.overview();
      setNow(new Date(NOW.getTime() + 16 * 60_000));
      await service.overview();
      expect(neon.measure).toHaveBeenCalledTimes(2);
    });

    it('não aproveita a leitura do mês anterior', async () => {
      const neon = source('neon', { ttlMs: 60 * 24 * 60 * 60_000 });
      const { service, setNow } = build([neon]);
      await service.overview();
      setNow(new Date('2027-01-01T00:05:00.000Z'));
      await service.overview();
      expect(neon.measure).toHaveBeenCalledTimes(2);
    });

    it('não guarda uma falha', async () => {
      const measure = jest
        .fn()
        .mockRejectedValueOnce(new SourceError('fora'))
        .mockResolvedValue({ spentUsd: 1, forecastUsd: 2, lines: [], warnings: [] });
      const { service } = build([source('neon', { measure })]);
      expect((await service.overview()).services[0]!.status).toBe('error');
      expect((await service.overview()).services[0]!.status).toBe('ok');
    });
  });

  it('salvar os limites devolve a página já recalculada', async () => {
    const { service, repository } = build([source('neon')]);
    const settings = { usdBrl: 5.6, limits: { ...NO_LIMITS, neon: 100 } };
    await service.updateSettings(settings);
    expect(repository.saveSettings).toHaveBeenCalledWith(settings);
    expect(repository.getSettings).toHaveBeenCalled();
  });
});

describe('alertFor', () => {
  const mid = monthWindow(NOW);
  const early = monthWindow(new Date('2026-12-02T12:00:00.000Z'));

  it.each([
    ['sem limite', 500, 900, null, mid, null],
    ['tranquilo', 30, 60, 100, mid, null],
    ['já passou', 120, 240, 100, mid, 'over'],
    ['vai passar', 60, 120, 100, mid, 'forecast'],
    ['chegando', 85, 95, 100, mid, 'near'],
    ['dia 2, só a previsão é alta', 10, 300, 100, early, null],
    ['dia 2, já passou de verdade', 150, 4000, 100, early, 'over'],
  ] as const)('%s', (_label, spentBrl, forecastBrl, limitBrl, month, expected) => {
    expect(alertFor({ spentBrl, forecastBrl, limitBrl }, month)).toBe(expected);
  });
});

describe('CostAlerter', () => {
  function overview(spentBrl: number, limitBrl: number | null): CostOverview {
    return {
      generatedAt: NOW,
      month: '2026-12',
      settings: { usdBrl: 5, limits: NO_LIMITS },
      recipients: [],
      total: { spentBrl, forecastBrl: spentBrl, limitBrl: null, level: 'none', missing: [] },
      services: [
        {
          id: 'neon',
          name: 'Banco de dados (Neon)',
          kind: 'estimated',
          status: 'ok',
          error: null,
          spentBrl,
          forecastBrl: spentBrl,
          limitBrl,
          level: 'none',
          lines: [],
          warnings: [],
        },
      ],
    };
  }

  function buildAlerter(spentBrl: number, limitBrl: number | null) {
    const service = { overview: jest.fn().mockResolvedValue(overview(spentBrl, limitBrl)) };
    const repository = {
      claimAlert: jest.fn().mockResolvedValue(true),
      releaseAlerts: jest.fn(),
      adminRecipients: jest.fn().mockResolvedValue([{ name: 'Ana', email: 'ana@exemplo.test' }]),
    };
    const mail = { sendCostAlert: jest.fn() };
    const alerter = new CostAlerter(
      service,
      repository,
      mail,
      () => NOW,
      'https://app.test/admin/gastos',
    );
    return { alerter, service, repository, mail };
  }

  it('manda o aviso para as administradoras', async () => {
    const { alerter, service, repository, mail } = buildAlerter(520, 500);
    await expect(alerter.run()).resolves.toBe(1);

    expect(service.overview).toHaveBeenCalledWith({ refresh: true });
    expect(repository.claimAlert).toHaveBeenCalledWith('2026-12', 'neon', 'over');
    expect(mail.sendCostAlert).toHaveBeenCalledWith(
      { name: 'Ana', email: 'ana@exemplo.test' },
      [
        {
          label: 'Banco de dados (Neon)',
          level: 'over',
          spentBrl: 520,
          forecastBrl: 520,
          limitBrl: 500,
        },
      ],
      'https://app.test/admin/gastos',
    );
  });

  it('não repete um aviso que já saiu no mês', async () => {
    const { alerter, repository, mail } = buildAlerter(520, 500);
    repository.claimAlert.mockResolvedValue(false);
    await expect(alerter.run()).resolves.toBe(0);
    expect(mail.sendCostAlert).not.toHaveBeenCalled();
  });

  it('sem limite definido não manda nada', async () => {
    const { alerter, repository } = buildAlerter(5000, null);
    await expect(alerter.run()).resolves.toBe(0);
    expect(repository.claimAlert).not.toHaveBeenCalled();
  });

  it('se o e-mail falha, desfaz a marca para tentar de novo', async () => {
    const { alerter, repository, mail } = buildAlerter(520, 500);
    mail.sendCostAlert.mockRejectedValue(new Error('resend fora'));
    await expect(alerter.run()).rejects.toThrow('resend fora');
    expect(repository.releaseAlerts).toHaveBeenCalledWith('2026-12', [
      expect.objectContaining({ service: 'neon', level: 'over' }),
    ]);
  });

  it('sem nenhuma conta admin, também não marca como enviado', async () => {
    const { alerter, repository } = buildAlerter(520, 500);
    repository.adminRecipients.mockResolvedValue([]);
    await expect(alerter.run()).rejects.toThrow('Nenhuma conta admin');
    expect(repository.releaseAlerts).toHaveBeenCalled();
  });
});
