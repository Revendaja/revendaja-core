import { buildTestSession, signTestAccessToken } from '../../../../test/helpers/token';

const sessionFindUnique = jest.fn();
const userFindUnique = jest.fn();

jest.mock('../../../database/prisma', () => ({
  prisma: {
    $queryRaw: async (...args: unknown[]) =>
      sessionHelpers.emulateSessionJoin(sessionFindUnique, userFindUnique, args),
    session: { findUnique: (...args: unknown[]) => sessionFindUnique(...args) },
    user: { findUnique: (...args: unknown[]) => userFindUnique(...args) },
  },
}));

const overview = jest.fn();
const updateSettings = jest.fn();

jest.mock('../costs.service', () => ({
  costsService: {
    overview: (...args: unknown[]) => overview(...args),
    updateSettings: (...args: unknown[]) => updateSettings(...args),
  },
}));

import * as sessionHelpers from '../../../../test/helpers/session';
import { buildApp } from '../../../app';

const USER_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const TOKEN = signTestAccessToken(USER_ID);
const SETTINGS = {
  usdBrl: 5.5,
  limits: { total: 500, neon: 200, fly: null, upstash: 60, s3: null, openai: null },
};

function signInAs(role: 'user' | 'admin') {
  userFindUnique.mockResolvedValue({
    id: USER_ID,
    name: 'Ana',
    email: 'ana@email.com',
    whatsapp: '5511982214432',
    passwordHash: 'hash',
    phoneVerifiedAt: new Date(),
    role,
    createdAt: new Date(),
  });
}

async function call(
  method: 'GET' | 'PUT',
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
  overview.mockResolvedValue({ month: '2026-12' });
  updateSettings.mockResolvedValue({ month: '2026-12' });
  signInAs('admin');
});

describe.each([
  ['GET', '/admin/costs', undefined],
  ['PUT', '/admin/costs/settings', SETTINGS],
] as const)('%s %s', (method, url, body) => {
  it('sem login: 401', async () => {
    expect((await call(method, url, body, null)).statusCode).toBe(401);
  });

  it('conta comum: 403, sem tocar no serviço', async () => {
    signInAs('user');
    expect((await call(method, url, body)).statusCode).toBe(403);
    expect(overview).not.toHaveBeenCalled();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('administradora: 200', async () => {
    expect((await call(method, url, body)).statusCode).toBe(200);
  });
});

describe('GET /admin/costs', () => {
  it('usa o cache por padrão', async () => {
    await call('GET', '/admin/costs');
    expect(overview).toHaveBeenCalledWith({ refresh: false });
  });

  it('?refresh=true lê de novo dos provedores', async () => {
    await call('GET', '/admin/costs?refresh=true');
    expect(overview).toHaveBeenCalledWith({ refresh: true });
  });
});

describe('PUT /admin/costs/settings', () => {
  it('grava a cotação e os limites', async () => {
    await call('PUT', '/admin/costs/settings', SETTINGS);
    expect(updateSettings).toHaveBeenCalledWith(SETTINGS);
  });

  it.each([
    ['limite negativo', { ...SETTINGS, limits: { ...SETTINGS.limits, neon: -10 } }],
    ['cotação zero', { ...SETTINGS, usdBrl: 0 }],
    ['limite faltando', { usdBrl: 5.5, limits: { total: 500 } }],
  ])('%s: 400', async (_label, body) => {
    expect((await call('PUT', '/admin/costs/settings', body)).statusCode).toBe(400);
    expect(updateSettings).not.toHaveBeenCalled();
  });
});
