import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as api from '@/lib/api/fiscal';
import { ApiError } from '@/lib/api/errors';
import type { FiscalInvoice, FiscalOverview, FiscalSettings, SaleDetail } from '@/lib/api/types';
import { isValidCnpj, isValidCpf, parseRecipient, recipientToForm, withPrintFormat } from '@/lib/utils/fiscal';
import { saleContentKey } from '@/lib/utils/saleAttempt';
import { renderWithQuery } from '@/test/utils';
import { SaleInvoiceCard } from './SaleInvoiceCard';
import { SaleInvoiceChoice } from './SaleInvoiceChoice';

vi.mock('@/lib/api/fiscal');

const settings: FiscalSettings = {
  cnpj: '11222333000181',
  legalName: 'Ana Souza Cosmeticos LTDA',
  tradeName: null,
  stateRegistration: '123456789',
  regime: 'simples_nacional',
  email: null,
  phone: null,
  zipCode: '20040002',
  street: 'Rua da Assembleia',
  number: '10',
  complement: null,
  district: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
  certificateExpiresAt: null,
  hasCscProduction: true,
  hasCscHomologation: true,
  environment: 'producao',
  autoEmit: true,
  defaultModel: 'nfce',
  printFormat: 'mm80',
  cardPaymentCode: '03',
  ibsCbsEnabled: false,
  cbsRate: 0.9,
  ibsStateRate: 0.1,
  ibsCityRate: 0,
};

const overview: FiscalOverview = { available: true, planAllowed: true, configured: true, settings };

const sale: SaleDetail = {
  id: 'sale-1',
  number: 42,
  createdAt: '2026-12-16T15:00:00.000Z',
  status: 'paid',
  source: 'manual',
  paymentMethod: 'pix',
  installments: null,
  total: 100,
  customerName: 'Maria',
  customerWhatsapp: null,
  fulfillment: null,
  items: [],
  deliveryAddress: null,
  cashChangeFor: null,
  discount: 0,
  couponCode: null,
};

function invoice(overrides: Partial<FiscalInvoice> = {}): FiscalInvoice {
  return {
    id: 'inv-1',
    saleId: 'sale-1',
    saleNumber: 42,
    model: 'nfce',
    environment: 'producao',
    status: 'authorized',
    total: 100,
    message: null,
    accessKey: '3326121122233300018165001000000123',
    number: '123',
    series: '1',
    recipient: null,
    authorizedAt: '2026-12-16T15:01:00.000Z',
    cancelledAt: null,
    cancelReason: null,
    corrections: [],
    createdAt: '2026-12-16T15:00:00.000Z',
    ...overrides,
  };
}

function arrangeCard(invoices: FiscalInvoice[], fiscal: FiscalOverview = overview) {
  vi.mocked(api.getFiscalOverview).mockResolvedValue(fiscal);
  vi.mocked(api.listSaleInvoices).mockResolvedValue({ items: invoices });
  return renderWithQuery(<SaleInvoiceCard sale={sale} />);
}

describe('utilitários fiscais', () => {
  it.each([
    ['52998224725', true],
    ['52998224724', false],
    ['11111111111', false],
  ])('CPF %s → %s', (value, expected) => {
    expect(isValidCpf(value)).toBe(expected);
  });

  it.each([
    ['11222333000181', true],
    ['12ABC34501DE35', true],
    ['11222333000182', false],
  ])('CNPJ %s → %s', (value, expected) => {
    expect(isValidCnpj(value)).toBe(expected);
  });

  it('NFC-e em branco sai sem identificar o cliente', () => {
    expect(parseRecipient(recipientToForm(null), 'nfce')).toEqual({ ok: true, recipient: null });
  });

  it('NFC-e com CPF mascarado manda só os números', () => {
    const form = { ...recipientToForm(null), document: '529.982.247-25' };
    expect(parseRecipient(form, 'nfce')).toEqual({
      ok: true,
      recipient: { document: '52998224725', name: null, email: null },
    });
  });

  it('NF-e sem endereço não passa', () => {
    const form = { ...recipientToForm(null), document: '52998224725', name: 'Maria' };
    expect(parseRecipient(form, 'nfe')).toEqual({ ok: false, error: 'O CEP tem 8 números.' });
  });

  it('aplica o tamanho da bobina no HTML do DANFE', () => {
    expect(withPrintFormat('<html><head></head><body/></html>', 'mm58')).toContain('size:58mm');
  });

  it('mudar a escolha da nota muda a chave da tentativa de venda', () => {
    const base = { customerName: 'Ana', paymentMethod: 'pix', items: [] };
    expect(saleContentKey(base)).not.toBe(saleContentKey({ ...base, invoice: { model: 'nfce' } }));
  });
});

describe('SaleInvoiceChoice', () => {
  it('não aparece para quem não configurou o fiscal', async () => {
    vi.mocked(api.getFiscalOverview).mockResolvedValue({ ...overview, configured: false, settings: null });
    const { container } = renderWithQuery(<SaleInvoiceChoice value={null} onChange={vi.fn()} />);
    await waitFor(() => expect(api.getFiscalOverview).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('com emissão automática, o formato padrão vem marcado', async () => {
    vi.mocked(api.getFiscalOverview).mockResolvedValue(overview);
    renderWithQuery(<SaleInvoiceChoice value={null} onChange={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'NFC-e' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sem emissão automática, "Sem nota" vem marcado', async () => {
    vi.mocked(api.getFiscalOverview).mockResolvedValue({ ...overview, settings: { ...settings, autoEmit: false } });
    renderWithQuery(<SaleInvoiceChoice value={null} onChange={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Sem nota' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('escolher NF-e avisa a tela', async () => {
    vi.mocked(api.getFiscalOverview).mockResolvedValue(overview);
    const onChange = vi.fn();
    renderWithQuery(<SaleInvoiceChoice value={null} onChange={onChange} />);
    await userEvent.click(await screen.findByRole('button', { name: 'NF-e' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ model: 'nfe' }));
  });
});

describe('SaleInvoiceCard', () => {
  it('venda sem nota oferece emitir', async () => {
    arrangeCard([]);
    expect(await screen.findByRole('button', { name: 'Emitir nota fiscal' })).toBeInTheDocument();
  });

  it('com nota autorizada mostra os arquivos e o cancelamento, e não oferece emitir outra', async () => {
    arrangeCard([invoice()]);
    expect(await screen.findByText('Autorizada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Baixar XML' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar nota' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Emitir nota fiscal' })).not.toBeInTheDocument();
  });

  it('nota que não saiu mostra o motivo e o caminho para corrigir', async () => {
    arrangeCard([invoice({ status: 'action_required', accessKey: null, message: 'Informe o NCM de "Perfume".' })]);
    expect(await screen.findByText('Informe o NCM de "Perfume".')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Corrigir e emitir' })).toBeInTheDocument();
  });

  it('quem saiu do plano continua vendo a nota', async () => {
    arrangeCard([invoice()], { ...overview, planAllowed: false });
    expect(await screen.findByRole('button', { name: 'Baixar XML' })).toBeInTheDocument();
  });

  it('cancelar exige justificativa de 15 caracteres antes de chamar a API', async () => {
    arrangeCard([invoice()]);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar nota' }));
    await userEvent.type(screen.getByLabelText('Justificativa'), 'curta');
    await userEvent.click(screen.getAllByRole('button', { name: 'Cancelar nota' }).at(-1)!);

    expect(screen.getByRole('alert')).toHaveTextContent('pelo menos 15 caracteres');
    expect(api.cancelInvoice).not.toHaveBeenCalled();
  });

  it('cancela na SEFAZ com a justificativa digitada', async () => {
    vi.mocked(api.cancelInvoice).mockResolvedValue(invoice({ status: 'cancelled' }));
    arrangeCard([invoice()]);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar nota' }));
    await userEvent.type(screen.getByLabelText('Justificativa'), 'Cliente desistiu da compra');
    await userEvent.click(screen.getAllByRole('button', { name: 'Cancelar nota' }).at(-1)!);

    await waitFor(() => expect(api.cancelInvoice).toHaveBeenCalledWith('inv-1', 'Cliente desistiu da compra'));
  });

  it('se a emissão volta recusada, a janela fica aberta com o motivo', async () => {
    vi.mocked(api.requestInvoice).mockResolvedValue(invoice({ status: 'rejected', message: 'Rejeição: NCM inexistente' }));
    arrangeCard([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Emitir nota fiscal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Emitir NFC-e' }));

    expect(await screen.findByText('Rejeição: NCM inexistente')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(api.requestInvoice).toHaveBeenCalledWith({ saleId: 'sale-1', model: 'nfce', recipient: null }, expect.anything());
  });

  it('erro da API aparece na janela', async () => {
    vi.mocked(api.requestInvoice).mockRejectedValue(new ApiError(409, 'CONFLICT', 'Esta venda já tem uma nota fiscal emitida ou em emissão.'));
    arrangeCard([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Emitir nota fiscal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Emitir NFC-e' }));

    expect(await screen.findByText('Esta venda já tem uma nota fiscal emitida ou em emissão.')).toBeInTheDocument();
  });
});
