import { monthWindow, projectUsage } from '../costs.month';
import {
  flyMachinePrice,
  flySource,
  neonSource,
  openaiSource,
  s3Source,
  upstashSource,
} from '../costs.sources';

// Meio exato de dezembro (15,5 dos 31 dias): as previsões saem como o dobro do gasto até agora.
const MONTH = monthWindow(new Date('2026-12-16T12:00:00.000Z'));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

// fetch falso que responde pelo caminho da URL.
function fakeFetch(routes: Record<string, (init: RequestInit) => Response>) {
  return jest.fn(async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    const handler = routes[url.pathname];
    if (!handler) throw new Error(`rota não esperada: ${url.pathname}`);
    return handler(init!);
  }) as unknown as jest.MockedFunction<typeof fetch>;
}

const authOf = (init: RequestInit) => (init.headers as Record<string, string>).Authorization;

describe('monthWindow', () => {
  it('usa o mês de calendário em UTC', () => {
    expect(MONTH).toMatchObject({
      key: '2026-12',
      start: new Date('2026-12-01T00:00:00.000Z'),
      end: new Date('2027-01-01T00:00:00.000Z'),
      elapsed: 0.5,
    });
  });

  it('nas primeiras horas do mês não extrapola por menos de um dia', () => {
    const early = monthWindow(new Date('2026-12-01T02:00:00.000Z'));
    expect(projectUsage(1, early)).toBeCloseTo(31);
  });
});

describe('Neon', () => {
  const config = { apiKey: 'napi_teste', projectId: 'proj-1', url: 'https://neon.test/api/v2' };
  const project =
    (extra: object = {}) =>
    () =>
      json(200, { project: { org_id: 'org-1', ...extra } });
  const usage = (plan: string, metrics: Record<string, number>) => () =>
    json(200, {
      projects: [
        {
          periods: [
            {
              period_plan: plan,
              consumption: [
                {
                  metrics: Object.entries(metrics).map(([metric_name, value]) => ({
                    metric_name,
                    value,
                  })),
                },
              ],
            },
          ],
        },
      ],
    });
  const paths = (usageResponse: () => Response, projectResponse = project()) => ({
    '/api/v2/projects/proj-1': projectResponse,
    '/api/v2/consumption_history/v2/projects': usageResponse,
  });

  it('só conecta com a chave e o projeto', () => {
    expect(neonSource({ url: config.url }).isConfigured()).toBe(false);
    expect(neonSource({ url: config.url, apiKey: 'x' }).isConfigured()).toBe(false);
    expect(neonSource(config).isConfigured()).toBe(true);
  });

  it('calcula computação e armazenamento no plano Launch', async () => {
    const fetchFn = fakeFetch(
      paths(usage('launch', { compute_unit_seconds: 360_000, root_branch_bytes_month: 5e9 })),
    );
    const result = await neonSource(config, fetchFn).measure(MONTH);

    expect(result.spentUsd).toBeCloseTo(100 * 0.106 + 5 * 0.35);
    expect(result.forecastUsd).toBeCloseTo((100 * 0.106 + 5 * 0.35) * 2);
    expect(result.lines[0]).toEqual({
      label: 'Banco ligado: 100 horas de computação',
      usd: expect.closeTo(10.6),
    });
  });

  it('pede o consumo do mês, do projeto certo, com a chave', async () => {
    const fetchFn = fakeFetch(paths(usage('launch', {})));
    await neonSource(config, fetchFn).measure(MONTH);

    const [url, init] = fetchFn.mock.calls[1]!;
    const query = new URL(String(url)).searchParams;
    expect(query.get('from')).toBe('2026-12-01T00:00:00.000Z');
    expect(query.get('org_id')).toBe('org-1');
    expect(query.get('project_ids')).toBe('proj-1');
    expect(query.get('metrics')).toContain('compute_unit_seconds');
    expect(authOf(init!)).toBe('Bearer napi_teste');
  });

  it('usa o preço do plano Scale quando é esse o plano', async () => {
    const fetchFn = fakeFetch(paths(usage('scale', { compute_unit_seconds: 360_000 })));
    const result = await neonSource(config, fetchFn).measure(MONTH);
    expect(result.spentUsd).toBeCloseTo(22.2);
  });

  it('tráfego só custa depois dos 500 GB inclusos, contando a projeção na previsão', async () => {
    const fetchFn = fakeFetch(paths(usage('launch', { public_network_transfer_bytes: 400e9 })));
    const result = await neonSource(config, fetchFn).measure(MONTH);
    expect(result.spentUsd).toBe(0);
    expect(result.forecastUsd).toBeCloseTo(300 * 0.09);
  });

  it('soma histórico, backups e branches extras', async () => {
    const fetchFn = fakeFetch(
      paths(
        usage('launch', {
          instant_restore_bytes_month: 10e9,
          snapshot_storage_bytes_month: 10e9,
          extra_branches_month: 2,
        }),
      ),
    );
    const result = await neonSource(config, fetchFn).measure(MONTH);
    expect(result.spentUsd).toBeCloseTo(2 + 0.9 + 3);
    expect(result.lines.map((line) => line.label)).toEqual(
      expect.arrayContaining(['Backups manuais', 'Branches extras']),
    );
  });

  it('no plano gratuito (403 no consumo) mostra o uso contra o limite grátis', async () => {
    const fetchFn = fakeFetch(
      paths(() => json(403, {}), project({ compute_time_seconds: 30 * 3600 })),
    );
    const result = await neonSource(config, fetchFn).measure(MONTH);
    expect(result).toMatchObject({ spentUsd: 0, forecastUsd: 0, warnings: [] });
    expect(result.lines).toEqual(
      expect.arrayContaining([
        { label: 'Banco ligado: cerca de 30 de 100 horas grátis', usd: null },
      ]),
    );
  });

  it('no gratuito avisa antes de acabar as horas, porque o Neon desliga o banco', async () => {
    const fetchFn = fakeFetch(
      paths(() => json(403, {}), project({ compute_time_seconds: 70 * 3600 })),
    );
    const result = await neonSource(config, fetchFn).measure(MONTH);
    expect(result.warnings).toEqual([expect.stringContaining('desliga o banco')]);
  });

  it.each([
    [401, 'O Neon recusou a chave. Confira MONITOR_NEON_API_KEY.'],
    [404, 'O Neon não achou esse projeto. Confira MONITOR_NEON_PROJECT_ID.'],
    [500, 'O Neon respondeu com erro 500.'],
  ])('HTTP %i vira uma mensagem para a tela', async (status, message) => {
    const fetchFn = fakeFetch(paths(usage('launch', {}), () => json(status, {})));
    await expect(neonSource(config, fetchFn).measure(MONTH)).rejects.toThrow(message);
  });

  it('falha de rede não vaza o erro original', async () => {
    const fetchFn = jest.fn().mockRejectedValue(new Error('napi_teste vazou'));
    await expect(
      neonSource(config, fetchFn as unknown as typeof fetch).measure(MONTH),
    ).rejects.toThrow('O Neon não respondeu. Tente atualizar daqui a pouco.');
  });
});

describe('Fly', () => {
  const guest = (memory_mb: number, cpu_kind = 'shared', cpus = 1) => ({
    config: { guest: { cpu_kind, cpus, memory_mb } },
  });

  it.each([
    ['1 GB em Ashburn', { region: 'iad', ...guest(1024) }, 6.7],
    ['1 GB em São Paulo', { region: 'gru', ...guest(1024) }, 6.7 * 1.615],
    ['256 MB em Ashburn', { region: 'iad', ...guest(256) }, 2.2],
    ['2 CPUs com 512 MB', { region: 'iad', ...guest(512, 'shared', 2) }, 4.4],
  ])('preço de %s', (_label, machine, expected) => {
    expect(flyMachinePrice(machine)).toBeCloseTo(expected);
  });

  it('não inventa preço de CPU dedicada', () => {
    expect(flyMachinePrice({ region: 'gru', ...guest(4096, 'performance', 2) })).toBeNull();
  });

  const config = { token: 'fm2_teste', org: 'personal', url: 'https://fly.test' };
  const routes = (machines: object[], volumes: object[] = []) => ({
    '/v1/apps': () => json(200, { apps: [{ name: 'revendaja-core' }] }),
    '/v1/apps/revendaja-core/machines': () => json(200, machines),
    '/v1/apps/revendaja-core/volumes': () => json(200, volumes),
  });
  const running = {
    state: 'started',
    region: 'gru',
    created_at: '2026-11-02T12:00:00Z',
    ...guest(1024),
  };

  it('máquina ligada o mês todo: metade gasta, o mês inteiro previsto', async () => {
    const result = await flySource(config, fakeFetch(routes([running]))).measure(MONTH);
    expect(result.spentUsd).toBeCloseTo((6.7 * 1.615) / 2);
    expect(result.forecastUsd).toBeCloseTo(6.7 * 1.615);
  });

  it('máquina criada no meio do mês só conta a partir de quando existe', async () => {
    const machine = { ...running, created_at: '2026-12-16T12:00:00Z' };
    const result = await flySource(config, fakeFetch(routes([machine]))).measure(MONTH);
    expect(result.spentUsd).toBeCloseTo(0);
    expect(result.forecastUsd).toBeCloseTo((6.7 * 1.615) / 2);
  });

  it('avisa de máquina parada e ignora as destruídas', async () => {
    const result = await flySource(
      config,
      fakeFetch(routes([running, { state: 'stopped' }, { state: 'destroyed' }])),
    ).measure(MONTH);
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('1 máquina(s) parada(s)')]),
    );
  });

  it('soma o disco dos volumes', async () => {
    const result = await flySource(config, fakeFetch(routes([], [{ size_gb: 10 }]))).measure(MONTH);
    expect(result.forecastUsd).toBeCloseTo(1.5);
    expect(result.spentUsd).toBeCloseTo(0.75);
  });

  it('olha todos os apps da conta, para pegar um esquecido', async () => {
    const fetchFn = fakeFetch({
      '/v1/apps': () => json(200, { apps: [{ name: 'revendaja-core' }, { name: 'teste-antigo' }] }),
      '/v1/apps/revendaja-core/machines': () => json(200, [running]),
      '/v1/apps/revendaja-core/volumes': () => json(200, []),
      '/v1/apps/teste-antigo/machines': () => json(200, [running]),
      '/v1/apps/teste-antigo/volumes': () => json(200, []),
    });
    const result = await flySource(config, fetchFn).measure(MONTH);
    expect(result.lines.map((line) => line.label)).toEqual([
      expect.stringContaining('revendaja-core'),
      expect.stringContaining('teste-antigo'),
    ]);
  });

  it('manda token de `fly tokens create` como FlyV1 e tenta Bearer se levar 401', async () => {
    const seen: string[] = [];
    const fetchFn = fakeFetch({
      '/v1/apps': (init) => {
        seen.push(authOf(init));
        return seen.length === 1 ? json(401, {}) : json(200, { apps: [] });
      },
    });
    await flySource(config, fetchFn).measure(MONTH);
    expect(seen).toEqual(['FlyV1 fm2_teste', 'Bearer fm2_teste']);
  });

  it('token recusado nos dois formatos', async () => {
    const fetchFn = fakeFetch({ '/v1/apps': () => json(401, {}) });
    await expect(flySource(config, fetchFn).measure(MONTH)).rejects.toThrow(
      'O Fly recusou o token. Confira MONITOR_FLY_TOKEN.',
    );
  });
});

describe('Upstash', () => {
  const config = { email: 'eu@exemplo.test', apiKey: 'chave', url: 'https://upstash.test' };
  const routes = (database: object, stats: object) => ({
    '/v2/redis/databases': () => json(200, [{ database_id: 'db-1', ...database }]),
    '/v2/redis/stats/db-1': () => json(200, stats),
  });

  it('usa o valor que o próprio Upstash informa e projeta o plano por comando', async () => {
    const fetchFn = fakeFetch(
      routes(
        { database_name: 'revendaja', type: 'payg', budget: 20 },
        { total_monthly_billing: 4.7, total_monthly_requests: 2_350_000 },
      ),
    );
    const result = await upstashSource(config, fetchFn).measure(MONTH);
    expect(result).toEqual({
      spentUsd: 4.7,
      forecastUsd: 9.4,
      warnings: [],
      lines: [{ label: 'revendaja: 2.350.000 comandos (~4.700.000 até o fim do mês)', usd: 4.7 }],
    });
  });

  it('autentica com e-mail e chave', async () => {
    const fetchFn = fakeFetch(routes({ type: 'payg' }, {}));
    await upstashSource(config, fetchFn).measure(MONTH);
    expect(authOf(fetchFn.mock.calls[0]![1]!)).toBe(
      `Basic ${Buffer.from('eu@exemplo.test:chave').toString('base64')}`,
    );
  });

  it('avisa quando cobra por comando e não tem teto', async () => {
    const fetchFn = fakeFetch(routes({ database_name: 'revendaja', type: 'payg', budget: 0 }, {}));
    const result = await upstashSource(config, fetchFn).measure(MONTH);
    expect(result.warnings).toEqual([expect.stringContaining('sem teto de gasto')]);
  });

  it('plano de preço fixo não é extrapolado', async () => {
    const fetchFn = fakeFetch(routes({ type: 'pro' }, { total_monthly_billing: 10 }));
    const result = await upstashSource(config, fetchFn).measure(MONTH);
    expect(result).toMatchObject({ spentUsd: 10, forecastUsd: 10, warnings: [] });
  });

  it('chave recusada', async () => {
    const fetchFn = fakeFetch({ '/v2/redis/databases': () => json(401, {}) });
    await expect(upstashSource(config, fetchFn).measure(MONTH)).rejects.toThrow(
      'O Upstash recusou a chave',
    );
  });
});

describe('S3', () => {
  const config = { configured: true, region: 'sa-east-1' };

  it('cobra o espaço ocupado pelo preço de São Paulo', async () => {
    const measure = async () => ({ objects: 51_930, bytes: 10 * 2 ** 30, truncated: false });
    const result = await s3Source(config, measure).measure(MONTH);
    expect(result.forecastUsd).toBeCloseTo(0.405);
    expect(result.spentUsd).toBeCloseTo(0.2025);
    expect(result.lines[0]!.label).toBe('51.930 arquivos, 10 GB');
  });

  it('avisa quando o bucket não coube na leitura', async () => {
    const measure = async () => ({ objects: 500_000, bytes: 1, truncated: true });
    const result = await s3Source(config, measure).measure(MONTH);
    expect(result.warnings).toContain('O bucket é maior do que o monitor lê de uma vez.');
  });

  it('chave sem permissão de listar', async () => {
    const measure = async () => {
      throw Object.assign(new Error('nope'), { name: 'AccessDenied' });
    };
    await expect(s3Source(config, measure).measure(MONTH)).rejects.toThrow('s3:ListBucket');
  });
});

describe('OpenAI', () => {
  const repository = {
    aiTotals: jest.fn().mockResolvedValue({
      messages: 100,
      transcriptions: 20,
      inputTokens: 2_000_000,
      outputTokens: 1_000_000,
    }),
  };

  it('calcula pelos tokens e áudios registrados no mês', async () => {
    const source = openaiSource({ configured: true, model: 'gpt-6-luna' }, repository);
    const result = await source.measure(MONTH);
    expect(repository.aiTotals).toHaveBeenCalledWith('2026-12');
    expect(result.spentUsd).toBeCloseTo(0.2 + 0.5 + 0.045);
    expect(result.forecastUsd).toBeCloseTo(0.745 * 2);
    expect(result.warnings).toHaveLength(1);
  });

  it('avisa quando o modelo ligado não é o do preço usado', async () => {
    const source = openaiSource({ configured: true, model: 'gpt-6-sol' }, repository);
    const result = await source.measure(MONTH);
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringContaining('gpt-6-sol')]));
  });
});
