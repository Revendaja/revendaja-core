import { buildTestSession, signTestAccessToken } from '../../../../test/helpers/token';

const sessionFindUnique = jest.fn();
const userFindUnique = jest.fn();
const storeFindUnique = jest.fn();
const settingsFindUnique = jest.fn();
const invoiceFindFirst = jest.fn();
const invoiceFindMany = jest.fn();
const invoiceCount = jest.fn();
const queryRaw = jest.fn();

jest.mock('../../../database/prisma', () => ({
  prisma: {
    session: { findUnique: (...args: unknown[]) => sessionFindUnique(...args) },
    user: { findUnique: (...args: unknown[]) => userFindUnique(...args) },
    store: { findUnique: (...args: unknown[]) => storeFindUnique(...args) },
    fiscalSettings: { findUnique: (...args: unknown[]) => settingsFindUnique(...args) },
    fiscalInvoice: {
      findFirst: (...args: unknown[]) => invoiceFindFirst(...args),
      findMany: (...args: unknown[]) => invoiceFindMany(...args),
      count: (...args: unknown[]) => invoiceCount(...args),
    },
    $queryRaw: async (...args: unknown[]) =>
      sessionHelpers.sessionAwareQueryRaw(sessionFindUnique, userFindUnique, queryRaw, args),
  },
}));

import * as sessionHelpers from '../../../../test/helpers/session';
import { buildApp } from '../../../app';

const USER_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const TOKEN = signTestAccessToken(USER_ID);
const ID = '77777777-7777-4777-8777-777777777777';
const money = (value: number) => ({ toNumber: () => value });

function settingsRow() {
  return {
    storeId: 'store-1',
    cnpj: '11222333000181',
    legalName: 'Ana Souza Cosmeticos LTDA',
    tradeName: null,
    stateRegistration: '123456789',
    regime: 'mei',
    email: null,
    phone: null,
    zipCode: '20040002',
    street: 'Rua A',
    number: '10',
    complement: null,
    district: 'Centro',
    city: 'Rio de Janeiro',
    state: 'RJ',
    providerCompanyId: 42,
    tokenProduction: 'v1:segredo-producao',
    tokenHomologation: 'v1:segredo-homologacao',
    certificateExpiresAt: null,
    hasCscProduction: true,
    hasCscHomologation: false,
    environment: 'homologacao',
    autoEmit: false,
    defaultModel: 'nfce',
    printFormat: 'mm80',
    cardPaymentCode: '03',
    ibsCbsEnabled: false,
    cbsRate: money(0.9),
    ibsStateRate: money(0.1),
    ibsCityRate: money(0),
  };
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(
  method: Method,
  url: string,
  payload?: Record<string, unknown>,
  token: string | null = TOKEN,
) {
  const app = await buildApp();
  const response = await app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload ? { payload } : {}),
  });
  await app.close();
  return response;
}

beforeEach(() => {
  jest.resetAllMocks();
  sessionFindUnique.mockResolvedValue(buildTestSession(USER_ID));
  userFindUnique.mockResolvedValue({
    id: USER_ID,
    name: 'Ana Souza',
    email: 'ana@email.com',
    whatsapp: '5511982214432',
    passwordHash: 'hash',
    phoneVerifiedAt: new Date(),
    createdAt: new Date(),
  });
  storeFindUnique.mockResolvedValue({
    id: 'store-1',
    userId: USER_ID,
    storeName: 'Leal Perfumaria',
    handle: 'lealperfumaria',
    catalogLink: 'https://lealperfumaria.revendaja.com',
    isOnline: true,
    plan: 'premium',
    createdAt: new Date(),
  });
});

describe('rotas fiscais exigem login', () => {
  it.each<[Method, string]>([
    ['GET', '/fiscal/settings'],
    ['PATCH', '/fiscal/settings'],
    ['GET', '/fiscal/tax-profiles'],
    ['GET', '/fiscal/products'],
    ['GET', '/fiscal/invoices'],
    ['GET', `/fiscal/invoices/${ID}/xml`],
    ['GET', `/fiscal/invoices/${ID}/danfe`],
    ['GET', '/fiscal/export?month=2026-12'],
    ['GET', '/fiscal/sales-without-invoice'],
  ])('%s %s sem token: 401', async (method, url) => {
    const response = await call(
      method,
      url,
      method === 'PATCH' ? { autoEmit: false } : undefined,
      null,
    );
    expect(response.statusCode).toBe(401);
  });
});

describe('GET /fiscal/settings', () => {
  it('nunca devolve os tokens do emissor', async () => {
    settingsFindUnique.mockResolvedValue(settingsRow());
    const response = await call('GET', '/fiscal/settings');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      configured: true,
      planAllowed: true,
      settings: { cnpj: '11222333000181', regime: 'mei', cbsRate: 0.9 },
    });
    expect(response.body).not.toContain('segredo');
    expect(response.body).not.toContain('token');
  });

  it('loja sem cadastro fiscal', async () => {
    settingsFindUnique.mockResolvedValue(null);
    const response = await call('GET', '/fiscal/settings');
    expect(response.json()).toEqual({
      available: false,
      planAllowed: true,
      configured: false,
      settings: null,
    });
  });
});

describe('módulo desligado no servidor', () => {
  it('emitir responde 503 com mensagem para a loja', async () => {
    const response = await call('POST', '/fiscal/invoices', { saleId: ID, model: 'nfce' });
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe('FISCAL_NOT_CONFIGURED');
  });
});

describe('validação de entrada', () => {
  it.each<[string, Method, string, Record<string, unknown>]>([
    ['justificativa curta', 'POST', `/fiscal/invoices/${ID}/cancel`, { reason: 'curta' }],
    ['carta de correção curta', 'POST', `/fiscal/invoices/${ID}/correction`, { text: 'oi' }],
    [
      'faixa invertida',
      'POST',
      '/fiscal/inutilizations',
      { model: 'nfce', series: '1', from: 9, to: 5, reason: 'quebra de sequência' },
    ],
    ['modelo inexistente', 'POST', '/fiscal/invoices', { saleId: ID, model: 'recibo' }],
    ['NCM curto', 'PATCH', '/fiscal/products', { ids: [ID], ncm: '123' }],
  ])('%s: 400', async (_label, method, url, body) => {
    const response = await call(method, url, body);
    expect(response.statusCode).toBe(400);
  });

  it('mês inválido na exportação: 400', async () => {
    const response = await call('GET', '/fiscal/export?month=dezembro');
    expect(response.statusCode).toBe(400);
  });
});

describe('isolamento entre lojas', () => {
  it('o XML é procurado dentro da loja de quem pede', async () => {
    invoiceFindFirst.mockResolvedValue(null);
    const response = await call('GET', `/fiscal/invoices/${ID}/xml`);
    expect(response.statusCode).toBe(404);
    expect(invoiceFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID, storeId: 'store-1' } }),
    );
  });

  it('a lista de notas é filtrada pela loja', async () => {
    invoiceFindMany.mockResolvedValue([]);
    invoiceCount.mockResolvedValue(0);
    const response = await call('GET', '/fiscal/invoices?status=authorized');
    expect(response.statusCode).toBe(200);
    expect(invoiceFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { storeId: 'store-1', status: 'authorized' } }),
    );
  });
});
