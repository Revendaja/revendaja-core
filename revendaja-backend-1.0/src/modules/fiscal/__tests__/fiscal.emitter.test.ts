import { FiscalEmitter } from '../fiscal.emitter';
import { ProviderError, type FiscalProvider, type ProviderDocument } from '../fiscal.provider';
import type { FiscalRepository } from '../fiscal.repository';
import type { FiscalInvoice } from '../fiscal.types';
import {
  INVOICE_ID,
  PRODUCT_A,
  buildInvoice,
  buildProduct,
  buildProfile,
  buildSale,
  buildSettings,
} from './fiscal.fixtures';

const NOW = new Date('2026-12-16T15:01:00.000Z');

function document(overrides: Partial<ProviderDocument> = {}): ProviderDocument {
  return {
    status: 'authorized',
    message: 'Autorizado o uso da NF-e',
    sefazStatus: '100',
    accessKey: '3326121122233300018165001000000123',
    number: '123',
    series: '1',
    danfePath: '/notas/danfe.html',
    xmlPath: '/arquivos/nota.xml',
    cancelXmlPath: null,
    ...overrides,
  };
}

function build(invoice: FiscalInvoice | null = buildInvoice(), token: string | null = 'token') {
  const calls: string[] = [];
  const repository = {
    claim: jest.fn().mockResolvedValue(invoice),
    getSettings: jest.fn().mockResolvedValue(buildSettings()),
    loadSale: jest.fn().mockResolvedValue(buildSale()),
    loadProductFiscalData: jest.fn().mockResolvedValue(new Map([buildProduct(PRODUCT_A)])),
    listProfiles: jest.fn().mockResolvedValue([buildProfile()]),
    markSending: jest.fn().mockImplementation(async () => {
      calls.push('markSending');
    }),
    update: jest.fn().mockImplementation(async (_id, patch) => ({ ...invoice, ...patch })),
    findDueIds: jest.fn().mockResolvedValue([]),
  };
  const provider = {
    find: jest.fn().mockResolvedValue(null),
    emit: jest.fn().mockImplementation(async () => {
      calls.push('emit');
      return document();
    }),
    download: jest
      .fn()
      .mockResolvedValue({ contentType: 'application/xml', body: Buffer.from('<nfeProc/>') }),
  };
  const notify = jest.fn();
  const emitter = new FiscalEmitter(
    repository as unknown as FiscalRepository,
    provider as unknown as FiscalProvider,
    notify,
    () => NOW,
    () => token,
  );
  return { emitter, repository, provider, notify, calls };
}

describe('FiscalEmitter', () => {
  it('não faz nada se outra instância está com a nota', async () => {
    const { emitter, provider } = build(null);
    await emitter.process(INVOICE_ID);
    expect(provider.find).not.toHaveBeenCalled();
    expect(provider.emit).not.toHaveBeenCalled();
  });

  it('grava a referência ANTES de chamar o emissor', async () => {
    const { emitter, repository, calls } = build();
    await emitter.process(INVOICE_ID);
    expect(calls).toEqual(['markSending', 'emit']);
    expect(repository.markSending).toHaveBeenCalledWith(INVOICE_ID, `revendaja-${INVOICE_ID}-0`);
  });

  it('nota autorizada guarda chave, número e o XML', async () => {
    const { emitter, repository } = build();
    await emitter.process(INVOICE_ID);
    expect(repository.update).toHaveBeenCalledWith(
      INVOICE_ID,
      expect.objectContaining({
        status: 'authorized',
        accessKey: '3326121122233300018165001000000123',
        number: '123',
        xml: '<nfeProc/>',
        authorizedAt: NOW,
        nextCheckAt: null,
      }),
    );
  });

  it('falha ao baixar o XML não desfaz a autorização', async () => {
    const { emitter, repository, provider } = build();
    provider.download.mockRejectedValue(new ProviderError('unavailable', 'fora'));
    await emitter.process(INVOICE_ID);
    expect(repository.update).toHaveBeenCalledTimes(1);
    expect(repository.update.mock.calls[0]![1]).toMatchObject({ status: 'authorized' });
    expect(repository.update.mock.calls[0]![1]).not.toHaveProperty('xml');
  });

  it('NF-e em processamento fica na fila para consultar depois', async () => {
    const { emitter, repository, provider } = build(buildInvoice({ model: 'nfce' }));
    provider.emit.mockResolvedValue(document({ status: 'processing' }));
    await emitter.process(INVOICE_ID);
    expect(repository.update).toHaveBeenCalledWith(INVOICE_ID, {
      status: 'processing',
      nextCheckAt: new Date(NOW.getTime() + 15_000),
    });
  });

  it('recusa da SEFAZ guarda o motivo e o código', async () => {
    const { emitter, repository, provider } = build();
    provider.emit.mockResolvedValue(
      document({ status: 'rejected', message: 'Rejeição: NCM inexistente', sefazStatus: '778' }),
    );
    await emitter.process(INVOICE_ID);
    expect(repository.update).toHaveBeenCalledWith(INVOICE_ID, {
      status: 'rejected',
      message: 'Rejeição: NCM inexistente',
      sefazStatus: '778',
      nextCheckAt: null,
    });
  });

  it('falta de dado vira action_required sem chamar o emissor', async () => {
    const { emitter, repository, provider } = build();
    repository.listProfiles.mockResolvedValue([]);
    await emitter.process(INVOICE_ID);
    expect(provider.emit).not.toHaveBeenCalled();
    expect(repository.markSending).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith(
      INVOICE_ID,
      expect.objectContaining({ status: 'action_required' }),
    );
  });

  it.each([
    ['apagada', null],
    ['cancelada', buildSale({ status: 'cancelled' })],
  ])('venda %s antes do envio: não emite', async (_label, sale) => {
    const { emitter, repository, provider } = build();
    repository.loadSale.mockResolvedValue(sale);
    await emitter.process(INVOICE_ID);
    expect(provider.emit).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith(
      INVOICE_ID,
      expect.objectContaining({ status: 'rejected' }),
    );
  });

  it('loja sem token do emissor: action_required', async () => {
    const { emitter, repository, provider } = build(buildInvoice(), null);
    await emitter.process(INVOICE_ID);
    expect(provider.emit).not.toHaveBeenCalled();
    expect(repository.update).toHaveBeenCalledWith(
      INVOICE_ID,
      expect.objectContaining({
        status: 'action_required',
        message: 'Conclua a configuração fiscal da loja.',
      }),
    );
  });

  describe('depois de uma queda', () => {
    const interrupted = () => buildInvoice({ status: 'processing', ref: 'ref-antiga' });

    it('se o emissor autorizou o envio anterior, adota o resultado e NÃO emite de novo', async () => {
      const { emitter, repository, provider } = build(interrupted());
      provider.find.mockResolvedValue(document());
      await emitter.process(INVOICE_ID);
      expect(provider.emit).not.toHaveBeenCalled();
      expect(repository.update).toHaveBeenCalledWith(
        INVOICE_ID,
        expect.objectContaining({ status: 'authorized' }),
      );
    });

    it('se o pedido nunca chegou, reenvia com a MESMA referência', async () => {
      const { emitter, provider } = build(interrupted());
      await emitter.process(INVOICE_ID);
      expect(provider.emit).toHaveBeenCalledWith(
        'producao',
        'token',
        'nfce',
        'ref-antiga',
        expect.any(Object),
      );
    });

    it('se não dá para consultar, NÃO emite: espera e tenta de novo', async () => {
      const { emitter, repository, provider } = build(interrupted());
      provider.find.mockRejectedValue(new ProviderError('unavailable', 'fora'));
      await emitter.process(INVOICE_ID);
      expect(provider.emit).not.toHaveBeenCalled();
      expect(repository.update).toHaveBeenCalledWith(
        INVOICE_ID,
        expect.objectContaining({ nextCheckAt: new Date(NOW.getTime() + 30_000) }),
      );
      expect(repository.update.mock.calls[0]![1]).not.toHaveProperty('status');
    });

    // Recusar ou marcar action_required libera a venda, e o "Corrigir e emitir" mandaria uma segunda
    // nota com referência nova, sem sabermos se a primeira já foi autorizada.
    it.each(['auth', 'invalid'] as const)(
      'se a consulta falha com %s, a nota continua presa à venda',
      async (kind) => {
        const { emitter, repository, provider } = build(interrupted());
        provider.find.mockRejectedValue(new ProviderError(kind, 'recusado'));
        await emitter.process(INVOICE_ID);
        expect(provider.emit).not.toHaveBeenCalled();
        expect(repository.update).toHaveBeenCalledTimes(1);
        expect(repository.update.mock.calls[0]![1]).not.toHaveProperty('status');
      },
    );

    it('se o token da loja sumiu depois do envio, a nota continua presa à venda', async () => {
      const { emitter, repository, provider } = build(interrupted(), null);
      await emitter.process(INVOICE_ID);
      expect(provider.emit).not.toHaveBeenCalled();
      expect(repository.update).toHaveBeenCalledTimes(1);
      expect(repository.update.mock.calls[0]![1]).not.toHaveProperty('status');
    });
  });

  describe('erros do emissor no envio', () => {
    it.each([
      ['unavailable', undefined, 30_000],
      ['in_progress', undefined, 15_000],
    ] as const)('%s mantém a nota viva', async (kind, status, delay) => {
      const { emitter, repository, provider } = build();
      provider.emit.mockRejectedValue(new ProviderError(kind, 'x'));
      await emitter.process(INVOICE_ID);
      const patch = repository.update.mock.calls[0]![1];
      expect(patch.status).toBe(status);
      expect(patch.nextCheckAt).toEqual(new Date(NOW.getTime() + delay));
    });

    it.each([
      ['auth', 'action_required'],
      ['invalid', 'rejected'],
    ] as const)('%s termina em %s', async (kind, status) => {
      const { emitter, repository, provider } = build();
      provider.emit.mockRejectedValue(new ProviderError(kind, 'motivo'));
      await emitter.process(INVOICE_ID);
      expect(repository.update).toHaveBeenCalledWith(
        INVOICE_ID,
        expect.objectContaining({ status, message: 'motivo' }),
      );
    });

    it('erro inesperado solta a trava sem mudar o status', async () => {
      const { emitter, repository } = build();
      repository.loadSale.mockRejectedValue(new Error('banco caiu'));
      await emitter.process(INVOICE_ID);
      expect(repository.update).toHaveBeenCalledWith(INVOICE_ID, {
        nextCheckAt: new Date(NOW.getTime() + 30_000),
      });
    });
  });

  describe('aviso à loja', () => {
    it('nota automática que não saiu gera notificação', async () => {
      const { emitter, provider, notify } = build(buildInvoice({ automatic: true }));
      provider.emit.mockRejectedValue(new ProviderError('invalid', 'NCM inválido'));
      await emitter.process(INVOICE_ID);
      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('nota pedida à mão não notifica (a loja está olhando o resultado)', async () => {
      const { emitter, provider, notify } = build();
      provider.emit.mockRejectedValue(new ProviderError('invalid', 'NCM inválido'));
      await emitter.process(INVOICE_ID);
      expect(notify).not.toHaveBeenCalled();
    });

    it('falha na notificação não muda o resultado da nota', async () => {
      const { emitter, repository, provider, notify } = build(buildInvoice({ automatic: true }));
      provider.emit.mockRejectedValue(new ProviderError('invalid', 'NCM inválido'));
      notify.mockRejectedValue(new Error('push fora'));
      await emitter.process(INVOICE_ID);
      expect(repository.update).toHaveBeenCalledTimes(1);
    });
  });

  it('processDue passa por todas as notas vencidas da fila', async () => {
    const { emitter, repository } = build(null);
    repository.findDueIds.mockResolvedValue(['a', 'b']);
    await emitter.processDue();
    expect(repository.claim.mock.calls.map((call) => call[0])).toEqual(['a', 'b']);
  });
});
