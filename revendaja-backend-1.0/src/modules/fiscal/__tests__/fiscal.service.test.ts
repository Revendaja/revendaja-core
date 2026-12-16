import {
  AppError,
  ConflictError,
  NotFoundError,
  PlanLimitError,
} from '../../../shared/errors/AppError';
import type { Store } from '../../store/store.types';
import { decryptSecret } from '../fiscal.crypto';
import { ProviderError, type FiscalProvider } from '../fiscal.provider';
import type { ExportRow, FiscalRepository } from '../fiscal.repository';
import { saveCompanySchema, taxProfileSchema, type SaveCompanyInput } from '../fiscal.schema';
import { FiscalService, monthRange } from '../fiscal.service';
import {
  INVOICE_ID,
  SALE_ID,
  buildInvoice,
  buildProfile,
  buildSale,
  buildSettings,
} from './fiscal.fixtures';

const NOW = new Date('2026-12-16T15:00:00.000Z');
const KEY = 'chave-de-teste-com-mais-de-32-caracteres';

function buildStore(plan: Store['plan'] = 'premium'): Store {
  return {
    id: 'store-1',
    userId: 'user-1',
    storeName: 'Leal Perfumaria',
    handle: 'lealperfumaria',
    catalogLink: 'https://lealperfumaria.revendaja.com',
    isOnline: true,
    bio: null,
    logo: null,
    plan,
    defaultMinStock: 0,
    createdAt: NOW,
  };
}

function build({
  plan = 'premium' as Store['plan'],
  available = true,
  settings = buildSettings() as ReturnType<typeof buildSettings> | null,
} = {}) {
  const repository = {
    getSettings: jest.fn().mockResolvedValue(settings),
    claimCnpj: jest.fn().mockResolvedValue(true),
    releaseCnpjClaim: jest.fn(),
    saveRegistration: jest
      .fn()
      .mockImplementation(async (_storeId, data) => ({ ...buildSettings(), ...data })),
    updatePreferences: jest
      .fn()
      .mockImplementation(async (_storeId, changes) => ({ ...buildSettings(), ...changes })),
    listProfiles: jest.fn().mockResolvedValue([buildProfile()]),
    createProfile: jest.fn().mockImplementation(async (_storeId, data) => ({ id: 'p1', ...data })),
    updateProfile: jest.fn(),
    deleteProfile: jest.fn(),
    updateProducts: jest.fn().mockResolvedValue(2),
    loadSale: jest.fn().mockResolvedValue(buildSale()),
    requestInvoice: jest.fn().mockResolvedValue({ kind: 'queued', invoice: buildInvoice() }),
    findInvoice: jest.fn().mockResolvedValue(buildInvoice()),
    update: jest.fn().mockImplementation(async (_id, patch) => buildInvoice(patch)),
    addCorrection: jest
      .fn()
      .mockImplementation(async (_id, corrections) => buildInvoice({ corrections })),
    getXml: jest.fn(),
    saveXml: jest.fn(),
    listForExport: jest.fn().mockResolvedValue([]),
  };
  const provider = {
    registerCompany: jest.fn().mockResolvedValue({
      id: 99,
      tokenProduction: 'token-producao',
      tokenHomologation: 'token-homologacao',
      certificateExpiresAt: new Date('2027-10-01T00:00:00.000Z'),
    }),
    find: jest.fn(),
    cancel: jest.fn().mockResolvedValue({ cancelXmlPath: '/arquivos/cancelamento.xml' }),
    correct: jest.fn().mockResolvedValue({ number: 1 }),
    invalidateNumbers: jest.fn().mockResolvedValue({ message: 'Inutilização homologada' }),
    download: jest
      .fn()
      .mockResolvedValue({ contentType: 'application/xml', body: Buffer.from('<xml/>') }),
  };
  const emitter = { process: jest.fn(), processDue: jest.fn().mockResolvedValue(undefined) };
  const service = new FiscalService(
    repository as unknown as FiscalRepository,
    { findByUserId: jest.fn().mockResolvedValue(buildStore(plan)) },
    provider as unknown as FiscalProvider,
    emitter,
    () => available,
    () => KEY,
    () => 'token',
    () => NOW,
  );
  return { service, repository, provider, emitter };
}

function companyInput(overrides: Partial<SaveCompanyInput> = {}): SaveCompanyInput {
  return {
    ...saveCompanySchema.parse({
      company: {
        cnpj: '11.222.333/0001-81',
        legalName: 'Ana Souza Cosmeticos LTDA',
        stateRegistration: '123.456.789',
        regime: 'simples_nacional',
        zipCode: '20040-002',
        street: 'Rua da Assembleia',
        number: '10',
        district: 'Centro',
        city: 'Rio de Janeiro',
        state: 'RJ',
      },
      certificate: { base64: 'Y2VydGlmaWNhZG8=', password: 'segredo' },
      cscProduction: { id: '000001', code: 'ABC123' },
    }),
    ...overrides,
  };
}

describe('overview', () => {
  it('não mostra tokens nem o id no emissor', async () => {
    const { service } = build();
    const overview = await service.overview('user-1');
    expect(overview.configured).toBe(true);
    expect(overview.settings).not.toHaveProperty('tokenProduction');
    expect(overview.settings).not.toHaveProperty('tokenHomologation');
    expect(overview.settings).not.toHaveProperty('providerCompanyId');
  });

  it('loja no plano gratuito vê que o plano não inclui', async () => {
    const { service } = build({ plan: 'free', settings: null });
    await expect(service.overview('user-1')).resolves.toEqual({
      available: true,
      planAllowed: false,
      configured: false,
      settings: null,
    });
  });
});

describe('saveCompany', () => {
  const firstTime = () => build({ settings: null });

  it('reserva o CNPJ antes de falar com o emissor e guarda os tokens cifrados', async () => {
    const { service, repository, provider } = firstTime();
    await service.saveCompany('user-1', companyInput());

    expect(repository.claimCnpj.mock.invocationCallOrder[0]!).toBeLessThan(
      provider.registerCompany.mock.invocationCallOrder[0]!,
    );
    const saved = repository.saveRegistration.mock.calls[0]![1];
    expect(saved.tokenProduction).not.toContain('token-producao');
    expect(decryptSecret(saved.tokenProduction, KEY)).toBe('token-producao');
    expect(decryptSecret(saved.tokenHomologation, KEY)).toBe('token-homologacao');
  });

  it('não grava certificado, senha nem CSC', async () => {
    const { service, repository } = firstTime();
    await service.saveCompany('user-1', companyInput());

    const stored = JSON.stringify([
      repository.claimCnpj.mock.calls,
      repository.saveRegistration.mock.calls,
    ]);
    expect(stored).not.toContain('Y2VydGlmaWNhZG8=');
    expect(stored).not.toContain('segredo');
    expect(stored).not.toContain('ABC123');
  });

  it('CNPJ de outra loja: 409 e o emissor nem é chamado', async () => {
    const { service, repository, provider } = firstTime();
    repository.claimCnpj.mockResolvedValue(false);
    await expect(service.saveCompany('user-1', companyInput())).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(provider.registerCompany).not.toHaveBeenCalled();
  });

  it('primeiro cadastro sem certificado é recusado', async () => {
    const { service, provider } = firstTime();
    await expect(
      service.saveCompany('user-1', companyInput({ certificate: null })),
    ).rejects.toMatchObject({ code: 'CERTIFICATE_REQUIRED' });
    expect(provider.registerCompany).not.toHaveBeenCalled();
  });

  it('emissor recusou o certificado: solta o CNPJ e devolve o motivo', async () => {
    const { service, repository, provider } = firstTime();
    provider.registerCompany.mockRejectedValue(new ProviderError('invalid', 'Senha incorreta'));
    await expect(service.saveCompany('user-1', companyInput())).rejects.toMatchObject({
      statusCode: 422,
      message: 'O emissor não aceitou o cadastro: Senha incorreta',
    });
    expect(repository.releaseCnpjClaim).toHaveBeenCalledTimes(2);
  });

  it('CNPJ com dígito errado é recusado', async () => {
    const { service } = firstTime();
    const input = companyInput();
    input.company.cnpj = '11222333000182';
    await expect(service.saveCompany('user-1', input)).rejects.toMatchObject({
      code: 'CNPJ_INVALID',
    });
  });

  it('empresa já cadastrada não troca de CNPJ', async () => {
    const { service, provider } = build({ settings: buildSettings({ cnpj: '12ABC34501DE35' }) });
    await expect(service.saveCompany('user-1', companyInput())).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(provider.registerCompany).not.toHaveBeenCalled();
  });

  it('empresa já cadastrada atualiza sem reenviar o certificado', async () => {
    const { service, repository, provider } = build();
    await service.saveCompany('user-1', companyInput({ certificate: null }));
    expect(repository.claimCnpj).not.toHaveBeenCalled();
    expect(provider.registerCompany).toHaveBeenCalledWith(expect.any(Object), 42);
  });

  it('plano sem emissão: 403', async () => {
    const { service } = build({ plan: 'starter' });
    await expect(service.saveCompany('user-1', companyInput())).rejects.toBeInstanceOf(
      PlanLimitError,
    );
  });

  it('servidor sem emissor configurado: 503', async () => {
    const { service } = build({ available: false });
    await expect(service.saveCompany('user-1', companyInput())).rejects.toMatchObject({
      statusCode: 503,
    });
  });
});

describe('updatePreferences', () => {
  it('passar para produção exige confirmação', async () => {
    const { service, repository } = build({
      settings: buildSettings({ environment: 'homologacao' }),
    });
    await expect(
      service.updatePreferences('user-1', { environment: 'producao' }),
    ).rejects.toMatchObject({ code: 'PRODUCTION_CONFIRMATION_REQUIRED' });

    await service.updatePreferences('user-1', { environment: 'producao', confirmProduction: true });
    expect(repository.updatePreferences).toHaveBeenCalledWith('store-1', {
      environment: 'producao',
    });
  });

  it('não liga a emissão automática sem um grupo tributário padrão', async () => {
    const { service, repository } = build({ settings: buildSettings({ autoEmit: false }) });
    repository.listProfiles.mockResolvedValue([]);
    await expect(service.updatePreferences('user-1', { autoEmit: true })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('desligar a emissão automática é permitido mesmo depois de sair do plano', async () => {
    const { service, repository } = build({ plan: 'free' });
    await service.updatePreferences('user-1', { autoEmit: false });
    expect(repository.updatePreferences).toHaveBeenCalledWith('store-1', { autoEmit: false });
  });

  it('antes de cadastrar a empresa: pede a configuração', async () => {
    const { service } = build({ settings: null });
    await expect(service.updatePreferences('user-1', { autoEmit: false })).rejects.toMatchObject({
      code: 'FISCAL_SETUP_REQUIRED',
    });
  });
});

describe('grupos tributários e produtos', () => {
  const data = () => taxProfileSchema.parse(buildProfile({ isDefault: false }));

  it('o primeiro grupo nasce padrão', async () => {
    const { service, repository } = build();
    repository.listProfiles.mockResolvedValue([]);
    await expect(service.createProfile('user-1', data())).resolves.toMatchObject({
      isDefault: true,
    });
  });

  it('recusa código de ICMS de outro regime', async () => {
    const { service } = build();
    await expect(
      service.createProfile('user-1', { ...data(), icmsCode: '00' }),
    ).rejects.toMatchObject({ code: 'ICMS_CODE_MISMATCH' });
  });

  it('nome repetido: 409', async () => {
    const { service, repository } = build();
    repository.createProfile.mockResolvedValue('name_taken');
    await expect(service.createProfile('user-1', data())).rejects.toBeInstanceOf(ConflictError);
  });

  it('editar grupo de outra loja: 404', async () => {
    const { service, repository } = build();
    repository.updateProfile.mockResolvedValue(null);
    await expect(service.updateProfile('user-1', 'outro', data())).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('não deixa apontar produtos para o grupo de outra loja', async () => {
    const { service, repository } = build();
    await expect(
      service.updateProducts('user-1', { ids: ['a'], profileId: 'grupo-de-outra-loja' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(repository.updateProducts).not.toHaveBeenCalled();
  });
});

describe('requestInvoice', () => {
  const input = { saleId: SALE_ID, model: 'nfce' as const };

  it('enfileira no ambiente da loja e espera o emissor', async () => {
    const { service, repository, emitter } = build();
    await service.requestInvoice('user-1', input);
    expect(repository.requestInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ saleId: SALE_ID, environment: 'producao', automatic: false }),
    );
    expect(emitter.process).toHaveBeenCalledWith(INVOICE_ID);
  });

  it('venda de outra loja: 404', async () => {
    const { service, repository } = build();
    repository.loadSale.mockResolvedValue(null);
    await expect(service.requestInvoice('user-1', input)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('venda cancelada: 409', async () => {
    const { service, repository } = build();
    repository.loadSale.mockResolvedValue(buildSale({ status: 'cancelled' }));
    await expect(service.requestInvoice('user-1', input)).rejects.toBeInstanceOf(ConflictError);
  });

  it('venda que já tem nota viva: 409 e nada é enviado', async () => {
    const { service, repository, emitter } = build();
    repository.requestInvoice.mockResolvedValue({ kind: 'already_active' });
    await expect(service.requestInvoice('user-1', input)).rejects.toBeInstanceOf(ConflictError);
    expect(emitter.process).not.toHaveBeenCalled();
  });
});

describe('requestBulk', () => {
  it('só enfileira venda paga e sem nota viva', async () => {
    const { service, repository, emitter } = build();
    repository.loadSale
      .mockResolvedValueOnce(buildSale())
      .mockResolvedValueOnce(buildSale({ status: 'pending' }))
      .mockResolvedValueOnce(buildSale());
    repository.requestInvoice
      .mockResolvedValueOnce({ kind: 'queued', invoice: buildInvoice() })
      .mockResolvedValueOnce({ kind: 'already_active' });

    await expect(service.requestBulk('user-1', { saleIds: ['a', 'b', 'c'] })).resolves.toEqual({
      queued: 1,
      skipped: 2,
    });
    expect(emitter.processDue).toHaveBeenCalledTimes(1);
  });
});

describe('cancelInvoice', () => {
  const REASON = 'Cliente desistiu da compra';
  const authorized = () => buildInvoice({ status: 'authorized', ref: 'ref-1' });

  function arrange() {
    const deps = build();
    deps.repository.findInvoice.mockResolvedValue(authorized());
    return deps;
  }

  it('cancela na SEFAZ e guarda o XML do cancelamento', async () => {
    const { service, repository } = arrange();
    await service.cancelInvoice('user-1', INVOICE_ID, REASON);
    expect(repository.update).toHaveBeenCalledWith(INVOICE_ID, {
      status: 'cancelled',
      cancelledAt: NOW,
      cancelReason: REASON,
      message: null,
      cancelXml: '<xml/>',
    });
  });

  it('SEFAZ recusou (fora do prazo): a nota continua autorizada', async () => {
    const { service, repository, provider } = arrange();
    provider.cancel.mockRejectedValue(
      new ProviderError('invalid', 'Prazo de cancelamento excedido'),
    );
    await expect(service.cancelInvoice('user-1', INVOICE_ID, REASON)).rejects.toMatchObject({
      statusCode: 422,
      message: 'A SEFAZ não aceitou o cancelamento: Prazo de cancelamento excedido',
    });
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('emissor fora do ar: 502 e nada muda', async () => {
    const { service, repository, provider } = arrange();
    provider.cancel.mockRejectedValue(new ProviderError('unavailable', 'timeout'));
    await expect(service.cancelInvoice('user-1', INVOICE_ID, REASON)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('cancelamento anterior cuja resposta se perdeu é reconhecido', async () => {
    const { service, repository, provider } = arrange();
    provider.cancel.mockRejectedValue(new ProviderError('in_progress', 'já cancelada'));
    provider.find.mockResolvedValue({ status: 'cancelled', cancelXmlPath: null });
    await service.cancelInvoice('user-1', INVOICE_ID, REASON);
    expect(repository.update).toHaveBeenCalledWith(
      INVOICE_ID,
      expect.objectContaining({ status: 'cancelled' }),
    );
  });

  it.each(['pending', 'processing', 'rejected'] as const)('nota %s não cancela', async (status) => {
    const { service, repository, provider } = arrange();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status }));
    await expect(service.cancelInvoice('user-1', INVOICE_ID, REASON)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(provider.cancel).not.toHaveBeenCalled();
  });

  it('quem saiu do plano continua podendo cancelar', async () => {
    const deps = build({ plan: 'free' });
    deps.repository.findInvoice.mockResolvedValue(authorized());
    await deps.service.cancelInvoice('user-1', INVOICE_ID, REASON);
    expect(deps.provider.cancel).toHaveBeenCalled();
  });

  it('nota de outra loja: 404', async () => {
    const { service, repository } = arrange();
    repository.findInvoice.mockResolvedValue(null);
    await expect(service.cancelInvoice('user-1', INVOICE_ID, REASON)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('refreshInvoice', () => {
  it('nota em processamento é levada adiante', async () => {
    const { service, repository, emitter } = build();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status: 'processing', ref: 'r' }));
    await service.refreshInvoice('user-1', INVOICE_ID);
    expect(emitter.process).toHaveBeenCalledWith(INVOICE_ID);
  });

  it('percebe um cancelamento feito por fora', async () => {
    const { service, repository, provider } = build();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status: 'authorized', ref: 'r' }));
    provider.find.mockResolvedValue({ status: 'cancelled' });
    await service.refreshInvoice('user-1', INVOICE_ID);
    expect(repository.update).toHaveBeenCalledWith(INVOICE_ID, {
      status: 'cancelled',
      cancelledAt: NOW,
    });
  });
});

describe('addCorrection', () => {
  const TEXT = 'O endereço correto é Rua do Ouvidor, 55';

  it('NF-e autorizada recebe a carta', async () => {
    const { service, repository } = build();
    repository.findInvoice.mockResolvedValue(
      buildInvoice({ model: 'nfe', status: 'authorized', ref: 'r' }),
    );
    await service.addCorrection('user-1', INVOICE_ID, TEXT);
    expect(repository.addCorrection).toHaveBeenCalledWith(INVOICE_ID, [
      { number: 1, text: TEXT, createdAt: NOW.toISOString() },
    ]);
  });

  it('NFC-e não tem carta de correção', async () => {
    const { service, repository } = build();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status: 'authorized', ref: 'r' }));
    await expect(service.addCorrection('user-1', INVOICE_ID, TEXT)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});

describe('invalidateNumbers', () => {
  it('manda o CNPJ da loja, não um vindo do cliente', async () => {
    const { service, provider } = build();
    await service.invalidateNumbers('user-1', {
      model: 'nfce',
      series: '1',
      from: 10,
      to: 12,
      reason: 'Falha no sistema anterior',
    });
    expect(provider.invalidateNumbers).toHaveBeenCalledWith('producao', 'token', 'nfce', {
      cnpj: '11222333000181',
      series: '1',
      from: 10,
      to: 12,
      reason: 'Falha no sistema anterior',
    });
  });
});

describe('arquivos', () => {
  it('XML guardado é devolvido sem ir ao emissor', async () => {
    const { service, repository, provider } = build();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status: 'authorized' }));
    repository.getXml.mockResolvedValue('<nfeProc/>');
    const file = await service.getXml('user-1', INVOICE_ID);
    expect(file.body.toString()).toBe('<nfeProc/>');
    expect(provider.download).not.toHaveBeenCalled();
  });

  it('XML que faltava é baixado e guardado', async () => {
    const { service, repository } = build();
    repository.findInvoice.mockResolvedValue(
      buildInvoice({ status: 'authorized', xmlPath: '/arquivos/x.xml' }),
    );
    repository.getXml.mockResolvedValue(null);
    await service.getXml('user-1', INVOICE_ID);
    expect(repository.saveXml).toHaveBeenCalledWith(INVOICE_ID, '<xml/>');
  });

  it('nota recusada não tem XML nem DANFE', async () => {
    const { service, repository } = build();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status: 'rejected' }));
    await expect(service.getXml('user-1', INVOICE_ID)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.getDanfe('user-1', INVOICE_ID)).rejects.toBeInstanceOf(ConflictError);
  });

  it.each([
    ['/notas/danfe.html', 'text/html; charset=utf-8'],
    ['/arquivos/danfe.pdf', 'application/pdf'],
  ])('DANFE %s sai como %s', async (danfePath, contentType) => {
    const { service, repository } = build();
    repository.findInvoice.mockResolvedValue(buildInvoice({ status: 'authorized', danfePath }));
    await expect(service.getDanfe('user-1', INVOICE_ID)).resolves.toMatchObject({ contentType });
  });
});

describe('exportMonth', () => {
  const row = (overrides: Partial<ExportRow> = {}): ExportRow => ({
    id: INVOICE_ID,
    saleNumber: 42,
    model: 'nfce',
    environment: 'producao',
    status: 'authorized',
    ref: 'r',
    total: 100.5,
    recipient: { name: '=HYPERLINK("http://mal.example")' },
    accessKey: 'CHAVE1',
    number: '123',
    series: '1',
    xmlPath: null,
    xml: '<nfeProc/>',
    cancelXml: null,
    authorizedAt: NOW,
    ...overrides,
  });

  it('o mês começa e termina no horário de Brasília', () => {
    expect(monthRange('2026-12')).toEqual({
      from: new Date('2026-12-01T03:00:00.000Z'),
      to: new Date('2027-01-01T03:00:00.000Z'),
    });
  });

  it('empacota XMLs, cancelamentos e o resumo', async () => {
    const { service, repository } = build();
    repository.listForExport.mockResolvedValue([
      row({ status: 'cancelled', cancelXml: '<procEventoNFe/>' }),
    ]);
    const file = await service.exportMonth('user-1', { month: '2026-12', environment: 'producao' });
    const content = file.body.toString('utf8');
    expect(file.filename).toBe('notas-2026-12.zip');
    expect(content).toContain('nfce/CHAVE1.xml');
    expect(content).toContain('nfce/cancelamentos/CHAVE1-cancelamento.xml');
    expect(content).toContain('resumo.csv');
    expect(content).toContain('cancelada');
  });

  it('o resumo não deixa o nome do cliente virar fórmula no Excel', async () => {
    const { service, repository } = build();
    repository.listForExport.mockResolvedValue([row()]);
    const file = await service.exportMonth('user-1', { month: '2026-12', environment: 'producao' });
    expect(file.body.toString('utf8')).toContain(`"'=HYPERLINK(""http://mal.example"")"`);
  });

  it('não entrega pacote incompleto se um XML não puder ser obtido', async () => {
    const { service, repository, provider } = build();
    repository.listForExport.mockResolvedValue([row({ xml: null, xmlPath: '/arquivos/x.xml' })]);
    provider.download.mockRejectedValue(new ProviderError('unavailable', 'fora'));
    await expect(
      service.exportMonth('user-1', { month: '2026-12', environment: 'producao' }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('mês sem nota: 404', async () => {
    const { service } = build();
    await expect(
      service.exportMonth('user-1', { month: '2026-12', environment: 'producao' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
