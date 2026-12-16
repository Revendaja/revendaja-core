import { SalesService } from '../../sales/sales.service';
import type { SalesRepository } from '../../sales/sales.repository';
import type { Sale } from '../../sales/sales.types';
import type { Store } from '../../store/store.types';
import { ConflictError } from '../../../shared/errors/AppError';
import { createFiscalSaleHooks, type PaidSale } from '../fiscal.hooks';
import { INVOICE_ID, SALE_ID, buildInvoice, buildSettings } from './fiscal.fixtures';

const NOW = new Date('2026-12-16T15:00:00.000Z');
const STORE = { id: 'store-1', plan: 'premium' as const };

function paidSale(overrides: Partial<PaidSale> = {}): PaidSale {
  return { id: SALE_ID, number: 42, total: 100, source: 'manual', createdAt: NOW, ...overrides };
}

function build(settings = buildSettings() as ReturnType<typeof buildSettings> | null) {
  const repository = {
    getSettings: jest.fn().mockResolvedValue(settings),
    saleHasInvoices: jest.fn().mockResolvedValue(false),
    requestInvoice: jest.fn().mockResolvedValue({ kind: 'queued', invoice: buildInvoice() }),
  };
  const emitter = { process: jest.fn() };
  const hooks = createFiscalSaleHooks({
    repository,
    emitter,
    isAvailable: () => true,
    now: () => NOW,
  });
  return { hooks, repository, emitter };
}

describe('nota ao ficar paga', () => {
  it('emissão automática ligada: enfileira no modelo padrão e dispara', async () => {
    const { hooks, repository, emitter } = build();
    await hooks.onSalePaid(STORE, paidSale(), null);
    expect(repository.requestInvoice).toHaveBeenCalledWith({
      storeId: 'store-1',
      saleId: SALE_ID,
      saleNumber: 42,
      total: 100,
      cnpj: '11222333000181',
      model: 'nfce',
      environment: 'producao',
      recipient: null,
      automatic: true,
    });
    expect(emitter.process).toHaveBeenCalledWith(INVOICE_ID);
  });

  it('emissão automática desligada: nada', async () => {
    const { hooks, repository } = build(buildSettings({ autoEmit: false }));
    await hooks.onSalePaid(STORE, paidSale(), null);
    expect(repository.requestInvoice).not.toHaveBeenCalled();
  });

  it('a escolha feita na venda vale mesmo com a automática desligada', async () => {
    const { hooks, repository } = build(buildSettings({ autoEmit: false }));
    const recipient = { document: '52998224725', name: 'Maria', email: null, address: null };
    await hooks.onSalePaid(STORE, paidSale(), { model: 'nfe', recipient });
    expect(repository.requestInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'nfe', recipient }),
    );
  });

  it('"sem nota" vale mesmo com a automática ligada', async () => {
    const { hooks, repository } = build();
    await hooks.onSalePaid(STORE, paidSale(), { model: 'none' });
    expect(repository.getSettings).not.toHaveBeenCalled();
  });

  it('venda manual com data antiga não emite sozinha', async () => {
    const { hooks, repository } = build();
    await hooks.onSalePaid(STORE, paidSale({ createdAt: new Date('2026-11-10T12:00:00Z') }), null);
    expect(repository.requestInvoice).not.toHaveBeenCalled();
  });

  it('pedido da vitrine pago dias depois emite', async () => {
    const { hooks, repository } = build();
    await hooks.onSalePaid(
      STORE,
      paidSale({ source: 'online', createdAt: new Date('2026-12-14T12:00:00Z') }),
      null,
    );
    expect(repository.requestInvoice).toHaveBeenCalled();
  });

  it('venda que já teve nota não ganha outra sozinha', async () => {
    const { hooks, repository } = build();
    repository.saleHasInvoices.mockResolvedValue(true);
    await hooks.onSalePaid(STORE, paidSale(), null);
    expect(repository.requestInvoice).not.toHaveBeenCalled();
  });

  it('empresa sem cadastro concluído: nada', async () => {
    const { hooks, repository } = build(buildSettings({ providerCompanyId: null }));
    await hooks.onSalePaid(STORE, paidSale(), null);
    expect(repository.requestInvoice).not.toHaveBeenCalled();
  });

  it('plano sem emissão: nada', async () => {
    const { hooks, repository } = build();
    await hooks.onSalePaid({ id: 'store-1', plan: 'starter' }, paidSale(), null);
    expect(repository.getSettings).not.toHaveBeenCalled();
  });

  it('servidor sem emissor configurado: nem consulta o banco', async () => {
    const repository = {
      getSettings: jest.fn(),
      saleHasInvoices: jest.fn(),
      requestInvoice: jest.fn(),
    };
    const hooks = createFiscalSaleHooks({ repository, isAvailable: () => false });
    await hooks.onSalePaid(STORE, paidSale(), null);
    expect(repository.getSettings).not.toHaveBeenCalled();
  });

  it('erro ao enfileirar não sobe para a venda', async () => {
    const { hooks, repository } = build();
    repository.requestInvoice.mockRejectedValue(new Error('banco fora'));
    await expect(hooks.onSalePaid(STORE, paidSale(), null)).resolves.toBeUndefined();
  });
});

describe('vendas com nota fiscal', () => {
  const store = { id: 'store-1', plan: 'premium' } as Store;

  function sale(overrides: Partial<Sale> = {}): Sale {
    return {
      id: SALE_ID,
      number: 42,
      createdAt: NOW,
      status: 'paid',
      source: 'manual',
      paymentMethod: 'pix',
      installments: null,
      total: 100,
      customerName: 'Ana',
      customerWhatsapp: null,
      fulfillment: null,
      deliveryAddress: null,
      cashChangeFor: null,
      discount: 0,
      couponCode: null,
      items: [],
      ...overrides,
    };
  }

  function service() {
    const repository = {
      findById: jest.fn().mockResolvedValue(sale({ hasActiveInvoice: true })),
      updateDetails: jest.fn(),
      remove: jest.fn(),
      cancel: jest.fn(),
      createSale: jest.fn().mockResolvedValue({ kind: 'created', sale: sale() }),
      markPaid: jest.fn().mockResolvedValue(sale({ source: 'online' })),
    };
    const hooks = { onSalePaid: jest.fn() };
    const sales = new SalesService(
      repository as unknown as SalesRepository,
      { findByUserId: jest.fn().mockResolvedValue(store) },
      hooks,
    );
    return { sales, repository, hooks };
  }

  it('não pode ser editada', async () => {
    const { sales, repository } = service();
    await expect(sales.update('user-1', SALE_ID, { customerName: 'Bia' })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(repository.updateDetails).not.toHaveBeenCalled();
  });

  it('não pode ser apagada', async () => {
    const { sales, repository } = service();
    await expect(sales.remove('user-1', SALE_ID)).rejects.toBeInstanceOf(ConflictError);
    expect(repository.remove).not.toHaveBeenCalled();
    expect(repository.cancel).not.toHaveBeenCalled();
  });

  it('pedido pendente com nota não pode ser cancelado', async () => {
    const { sales, repository } = service();
    repository.cancel.mockResolvedValue({ kind: 'has_invoice' });
    await expect(sales.cancel('user-1', SALE_ID)).rejects.toThrow(
      'Este pedido tem nota fiscal. Cancele a nota antes de cancelar o pedido.',
    );
  });

  it('registrar uma venda passa a escolha de nota adiante', async () => {
    const { sales, hooks } = service();
    const invoice = { model: 'nfce' as const };
    await sales.create('user-1', {
      clientRequestId: '44444444-4444-4444-8444-444444444444',
      customerName: 'Ana',
      paymentMethod: 'pix',
      items: [{ storeProductId: '22222222-2222-4222-8222-222222222222', quantity: 1 }],
      invoice,
    });
    expect(hooks.onSalePaid).toHaveBeenCalledWith(store, sale(), invoice);
  });

  it('marcar um pedido como pago avisa o fiscal', async () => {
    const { sales, hooks } = service();
    await sales.markPaid('user-1', SALE_ID);
    expect(hooks.onSalePaid).toHaveBeenCalledWith(store, sale({ source: 'online' }), null);
  });
});
