import { env } from '../../config/env';
import {
  AppError,
  ConflictError,
  NotFoundError,
  PlanLimitError,
} from '../../shared/errors/AppError';
import { logger } from '../../shared/logger';
import type { Paginated } from '../catalog/catalog.types';
import { FISCAL_PLANS } from '../store/store.plans';
import { storeRepository, type StoreRepository } from '../store/store.repository';
import type { Store } from '../store/store.types';
import { encryptSecret } from './fiscal.crypto';
import { isValidCnpj } from './fiscal.documents';
import { companyToken, fiscalEmitter, type FiscalEmitter } from './fiscal.emitter';
import { icmsCodesFor } from './fiscal.payload';
import {
  ProviderError,
  fiscalProvider,
  isFiscalConfigured,
  type FiscalProvider,
} from './fiscal.provider';
import {
  fiscalRepository,
  type ExportRow,
  type FiscalProductRow,
  type FiscalRepository,
  type SaleWithoutInvoice,
} from './fiscal.repository';
import type {
  BulkInvoicesInput,
  ExportQuery,
  InutilizationBody,
  ListFiscalProductsQuery,
  ListInvoicesQuery,
  RequestInvoiceInput,
  SalesWithoutInvoiceQuery,
  SaveCompanyInput,
  TaxProfileInput,
  UpdateFiscalProductsInput,
  UpdatePreferencesInput,
} from './fiscal.schema';
import type {
  FiscalInvoice,
  FiscalSettings,
  PublicFiscalSettings,
  TaxProfile,
} from './fiscal.types';
import { createZip, type ZipFile } from './fiscal.zip';

type StoreLookup = Pick<StoreRepository, 'findByUserId'>;
type Emitter = Pick<FiscalEmitter, 'process' | 'processDue'>;

export interface FiscalOverview {
  available: boolean;
  planAllowed: boolean;
  configured: boolean;
  settings: PublicFiscalSettings | null;
}

export interface FileResult {
  filename: string;
  contentType: string;
  body: Buffer;
}

// Campo a campo (e não "tudo menos os tokens"): coluna nova na tabela não vaza sem alguém decidir.
function toPublicSettings(settings: FiscalSettings): PublicFiscalSettings {
  return {
    cnpj: settings.cnpj,
    legalName: settings.legalName,
    tradeName: settings.tradeName,
    stateRegistration: settings.stateRegistration,
    regime: settings.regime,
    email: settings.email,
    phone: settings.phone,
    zipCode: settings.zipCode,
    street: settings.street,
    number: settings.number,
    complement: settings.complement,
    district: settings.district,
    city: settings.city,
    state: settings.state,
    certificateExpiresAt: settings.certificateExpiresAt,
    hasCscProduction: settings.hasCscProduction,
    hasCscHomologation: settings.hasCscHomologation,
    environment: settings.environment,
    autoEmit: settings.autoEmit,
    defaultModel: settings.defaultModel,
    printFormat: settings.printFormat,
    cardPaymentCode: settings.cardPaymentCode,
    ibsCbsEnabled: settings.ibsCbsEnabled,
    cbsRate: settings.cbsRate,
    ibsStateRate: settings.ibsStateRate,
    ibsCityRate: settings.ibsCityRate,
  };
}

// Traduz uma falha do emissor para a resposta HTTP, com a mensagem que a loja vai ler.
function toHttpError(error: unknown, prefix?: string): unknown {
  if (!(error instanceof ProviderError)) return error;
  const message =
    prefix && error.kind === 'invalid' ? `${prefix}: ${error.message}` : error.message;
  switch (error.kind) {
    case 'unavailable':
      return new AppError(
        'O emissor de notas não respondeu. Tente de novo em instantes.',
        502,
        'FISCAL_PROVIDER_UNAVAILABLE',
      );
    case 'in_progress':
      return new AppError(message, 409, 'FISCAL_IN_PROGRESS');
    case 'auth':
      return new AppError(message, 422, 'FISCAL_PROVIDER_AUTH');
    case 'invalid':
      return new AppError(message, 422, 'FISCAL_PROVIDER_REJECTED');
  }
}

// Célula do resumo em CSV. O apóstrofo na frente impede o Excel de tratar o texto como fórmula.
function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const BOM = String.fromCharCode(0xfeff);

function buildSummaryCsv(rows: readonly ExportRow[]): Buffer {
  const header = [
    'venda',
    'modelo',
    'serie',
    'numero',
    'chave de acesso',
    'situacao',
    'autorizada em',
    'total',
    'cliente',
  ];
  const lines = rows.map((row) =>
    [
      row.saleNumber,
      row.model === 'nfce' ? 'NFC-e' : 'NF-e',
      row.series,
      row.number,
      row.accessKey,
      row.status === 'cancelled' ? 'cancelada' : 'autorizada',
      row.authorizedAt
        ? row.authorizedAt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
        : null,
      row.total.toFixed(2).replace('.', ','),
      row.recipient?.name ?? null,
    ]
      .map(csvCell)
      .join(';'),
  );
  // BOM: é o que faz o Excel abrir os acentos certos.
  return Buffer.from(`${BOM}${[header.join(';'), ...lines].join('\r\n')}\r\n`, 'utf8');
}

// Início e fim (exclusivo) do mês "AAAA-MM" no horário de Brasília.
export function monthRange(month: string): { from: Date; to: Date } {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const at = (y: number, m: number) =>
    new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00-03:00`);
  return {
    from: at(year, monthNumber),
    to: monthNumber === 12 ? at(year + 1, 1) : at(year, monthNumber + 1),
  };
}

export class FiscalService {
  constructor(
    private readonly repository: FiscalRepository = fiscalRepository,
    private readonly stores: StoreLookup = storeRepository,
    private readonly provider: FiscalProvider = fiscalProvider,
    private readonly emitter: Emitter = fiscalEmitter,
    private readonly isAvailable: () => boolean = isFiscalConfigured,
    private readonly encryptionKey: () => string = () => env.FISCAL_ENCRYPTION_KEY ?? '',
    private readonly tokenFor: typeof companyToken = companyToken,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // --- Configuração ----------------------------------------------------------

  async overview(userId: string): Promise<FiscalOverview> {
    const store = await this.getStore(userId);
    const settings = await this.repository.getSettings(store.id);
    const configured = settings?.providerCompanyId != null;
    return {
      available: this.isAvailable(),
      planAllowed: FISCAL_PLANS.includes(store.plan),
      configured,
      settings: settings && configured ? toPublicSettings(settings) : null,
    };
  }

  // Cadastra (ou atualiza) a empresa da loja no emissor. O certificado, a senha e o CSC passam por
  // aqui e seguem para o emissor; nenhum dos três é gravado.
  async saveCompany(userId: string, input: SaveCompanyInput): Promise<PublicFiscalSettings> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    this.assertPlan(store);

    const { company } = input;
    if (!isValidCnpj(company.cnpj)) {
      throw new AppError('CNPJ inválido. Confira os números.', 400, 'CNPJ_INVALID');
    }

    const existing = await this.repository.getSettings(store.id);
    const companyId = existing?.providerCompanyId ?? null;
    if (companyId !== null && existing!.cnpj !== company.cnpj) {
      throw new ConflictError(
        'O CNPJ não pode ser trocado depois que a empresa foi cadastrada. Fale com o suporte.',
      );
    }
    if (companyId === null) {
      // O certificado é a prova de que quem cadastra responde por aquele CNPJ.
      if (!input.certificate) {
        throw new AppError(
          'Envie o certificado digital A1 (.pfx) e a senha dele.',
          400,
          'CERTIFICATE_REQUIRED',
        );
      }
      await this.repository.releaseCnpjClaim(store.id);
      if (!(await this.repository.claimCnpj(store.id, company))) {
        throw new ConflictError('Este CNPJ já está configurado em outra loja.');
      }
    }

    let registered;
    try {
      registered = await this.provider.registerCompany(
        {
          company,
          ...(input.certificate ? { certificate: input.certificate } : {}),
          ...(input.cscProduction ? { cscProduction: input.cscProduction } : {}),
          ...(input.cscHomologation ? { cscHomologation: input.cscHomologation } : {}),
          numbering: {
            ...(input.numbering?.nfce ? { nfce: input.numbering.nfce } : {}),
            ...(input.numbering?.nfe ? { nfe: input.numbering.nfe } : {}),
          },
        },
        companyId,
      );
    } catch (error) {
      if (companyId === null) await this.repository.releaseCnpjClaim(store.id);
      throw toHttpError(error, 'O emissor não aceitou o cadastro');
    }

    const key = this.encryptionKey();
    const saved = await this.repository.saveRegistration(store.id, {
      ...company,
      providerCompanyId: registered.id,
      tokenProduction: encryptSecret(registered.tokenProduction, key),
      tokenHomologation: encryptSecret(registered.tokenHomologation, key),
      certificateExpiresAt:
        registered.certificateExpiresAt ?? existing?.certificateExpiresAt ?? null,
      hasCscProduction: Boolean(input.cscProduction) || (existing?.hasCscProduction ?? false),
      hasCscHomologation: Boolean(input.cscHomologation) || (existing?.hasCscHomologation ?? false),
    });
    return toPublicSettings(saved);
  }

  async updatePreferences(
    userId: string,
    input: UpdatePreferencesInput,
  ): Promise<PublicFiscalSettings> {
    const store = await this.getStore(userId);
    const settings = await this.getSettings(store.id);
    const { confirmProduction, ...changes } = input;

    if (changes.environment === 'producao' && settings.environment !== 'producao') {
      this.assertPlan(store);
      if (!confirmProduction) {
        throw new AppError(
          'Confirme que quer passar para produção: as notas passam a valer de verdade.',
          400,
          'PRODUCTION_CONFIRMATION_REQUIRED',
        );
      }
    }
    if (changes.autoEmit === true && !settings.autoEmit) {
      this.assertPlan(store);
      const profiles = await this.repository.listProfiles(store.id);
      if (!profiles.some((profile) => profile.isDefault)) {
        throw new ConflictError(
          'Crie um grupo tributário padrão antes de ligar a emissão automática.',
        );
      }
    }

    return toPublicSettings(await this.repository.updatePreferences(store.id, changes));
  }

  // --- Grupos tributários ----------------------------------------------------

  async listProfiles(userId: string): Promise<TaxProfile[]> {
    const store = await this.getStore(userId);
    return this.repository.listProfiles(store.id);
  }

  async createProfile(userId: string, input: TaxProfileInput): Promise<TaxProfile> {
    const store = await this.getStore(userId);
    this.assertPlan(store);
    const settings = await this.getSettings(store.id);
    this.assertIcmsMatchesRegime(settings, input.icmsCode);

    // O primeiro grupo já nasce padrão: sem um padrão nenhuma nota sai.
    const profiles = await this.repository.listProfiles(store.id);
    const result = await this.repository.createProfile(store.id, {
      ...input,
      isDefault: input.isDefault || profiles.length === 0,
    });
    if (result === 'name_taken') throw new ConflictError('Você já tem um grupo com esse nome.');
    return result;
  }

  async updateProfile(userId: string, id: string, input: TaxProfileInput): Promise<TaxProfile> {
    const store = await this.getStore(userId);
    this.assertPlan(store);
    const settings = await this.getSettings(store.id);
    this.assertIcmsMatchesRegime(settings, input.icmsCode);

    const result = await this.repository.updateProfile(store.id, id, input);
    if (result === null) throw new NotFoundError('Grupo tributário não encontrado.');
    if (result === 'name_taken') throw new ConflictError('Você já tem um grupo com esse nome.');
    return result;
  }

  async deleteProfile(userId: string, id: string): Promise<void> {
    const store = await this.getStore(userId);
    if (!(await this.repository.deleteProfile(store.id, id))) {
      throw new NotFoundError('Grupo tributário não encontrado.');
    }
  }

  // --- Produtos --------------------------------------------------------------

  async listProducts(
    userId: string,
    query: ListFiscalProductsQuery,
  ): Promise<Paginated<FiscalProductRow>> {
    const store = await this.getStore(userId);
    const { items, total } = await this.repository.listProducts(store.id, query);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async updateProducts(
    userId: string,
    input: UpdateFiscalProductsInput,
  ): Promise<{ updated: number }> {
    const store = await this.getStore(userId);
    const { ids, ...changes } = input;
    if (changes.profileId) {
      // Sem esta checagem daria para apontar um produto para o grupo de outra loja.
      const profiles = await this.repository.listProfiles(store.id);
      if (!profiles.some((profile) => profile.id === changes.profileId)) {
        throw new NotFoundError('Grupo tributário não encontrado.');
      }
    }
    return { updated: await this.repository.updateProducts(store.id, ids, changes) };
  }

  // --- Notas -----------------------------------------------------------------

  async listInvoices(userId: string, query: ListInvoicesQuery): Promise<Paginated<FiscalInvoice>> {
    const store = await this.getStore(userId);
    const { items, total } = await this.repository.listInvoices(store.id, query);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async listSaleInvoices(userId: string, saleId: string): Promise<FiscalInvoice[]> {
    const store = await this.getStore(userId);
    return this.repository.listSaleInvoices(store.id, saleId);
  }

  async salesWithoutInvoice(
    userId: string,
    query: SalesWithoutInvoiceQuery,
  ): Promise<Paginated<SaleWithoutInvoice>> {
    const store = await this.getStore(userId);
    const { items, total } = await this.repository.listSalesWithoutInvoice(
      store.id,
      query.page,
      query.pageSize,
    );
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  // Emissão pedida à mão. Espera o emissor responder (a NFC-e é síncrona), então a resposta já traz
  // a nota autorizada, o motivo da recusa ou "processando".
  async requestInvoice(userId: string, input: RequestInvoiceInput): Promise<FiscalInvoice> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    this.assertPlan(store);
    const settings = await this.getSettings(store.id);

    const sale = await this.repository.loadSale(store.id, input.saleId);
    if (!sale) throw new NotFoundError('Venda não encontrada.');
    if (sale.status === 'cancelled') {
      throw new ConflictError('Uma venda cancelada não pode ter nota fiscal.');
    }

    const result = await this.repository.requestInvoice({
      storeId: store.id,
      saleId: sale.id,
      saleNumber: sale.number,
      total: sale.total,
      cnpj: settings.cnpj,
      model: input.model,
      environment: settings.environment,
      recipient: input.recipient ?? null,
      automatic: false,
    });
    if (result.kind === 'already_active') {
      throw new ConflictError('Esta venda já tem uma nota fiscal emitida ou em emissão.');
    }

    await this.emitter.process(result.invoice.id);
    return this.getInvoice(store.id, result.invoice.id);
  }

  // Coloca várias vendas pagas na fila de uma vez, no modelo padrão da loja.
  async requestBulk(
    userId: string,
    input: BulkInvoicesInput,
  ): Promise<{ queued: number; skipped: number }> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    this.assertPlan(store);
    const settings = await this.getSettings(store.id);

    let queued = 0;
    for (const saleId of new Set(input.saleIds)) {
      const sale = await this.repository.loadSale(store.id, saleId);
      if (!sale || sale.status !== 'paid') continue;
      const result = await this.repository.requestInvoice({
        storeId: store.id,
        saleId,
        saleNumber: sale.number,
        total: sale.total,
        cnpj: settings.cnpj,
        model: settings.defaultModel,
        environment: settings.environment,
        recipient: null,
        automatic: true,
      });
      if (result.kind === 'queued') queued += 1;
    }

    if (queued > 0) {
      void this.emitter
        .processDue()
        .catch((error: unknown) => logger.error({ err: error }, 'Falha ao emitir notas em lote'));
    }
    return { queued, skipped: input.saleIds.length - queued };
  }

  // Pergunta ao emissor como a nota está: resolve uma emissão pendente e percebe um cancelamento
  // feito por fora (pelo contador, por exemplo).
  async refreshInvoice(userId: string, id: string): Promise<FiscalInvoice> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    const invoice = await this.getInvoice(store.id, id);

    if (invoice.status === 'pending' || invoice.status === 'processing') {
      await this.emitter.process(id);
    } else if (invoice.status === 'authorized' && invoice.ref) {
      const token = await this.getToken(store.id, invoice);
      const remote = await this.provider
        .find(invoice.environment, token, invoice.model, invoice.ref)
        .catch((error: unknown) => {
          throw toHttpError(error);
        });
      if (remote?.status === 'cancelled') {
        await this.repository.update(id, { status: 'cancelled', cancelledAt: this.now() });
      }
    }
    return this.getInvoice(store.id, id);
  }

  async cancelInvoice(userId: string, id: string, reason: string): Promise<FiscalInvoice> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    const invoice = await this.getInvoice(store.id, id);
    if (invoice.status === 'cancelled') return invoice;
    if (invoice.status !== 'authorized' || !invoice.ref) {
      throw new ConflictError('Só uma nota autorizada pode ser cancelada.');
    }

    const token = await this.getToken(store.id, invoice);
    let cancelXmlPath: string | null;
    try {
      ({ cancelXmlPath } = await this.provider.cancel(
        invoice.environment,
        token,
        invoice.model,
        invoice.ref,
        reason,
      ));
    } catch (error) {
      // "Já processada" pode ser um cancelamento anterior cuja resposta se perdeu: confere.
      const remote =
        error instanceof ProviderError && error.kind === 'in_progress'
          ? await this.provider
              .find(invoice.environment, token, invoice.model, invoice.ref)
              .catch(() => null)
          : null;
      if (remote?.status !== 'cancelled') {
        throw toHttpError(error, 'A SEFAZ não aceitou o cancelamento');
      }
      cancelXmlPath = remote.cancelXmlPath;
    }

    const cancelXml = cancelXmlPath
      ? await this.provider
          .download(invoice.environment, token, cancelXmlPath)
          .then((file) => file.body.toString('utf8'))
          .catch(() => null)
      : null;
    return this.repository.update(id, {
      status: 'cancelled',
      cancelledAt: this.now(),
      cancelReason: reason,
      message: null,
      ...(cancelXml ? { cancelXml } : {}),
    });
  }

  async addCorrection(userId: string, id: string, text: string): Promise<FiscalInvoice> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    const invoice = await this.getInvoice(store.id, id);
    if (invoice.model !== 'nfe') {
      throw new ConflictError(
        'Carta de correção só existe para NF-e. A NFC-e precisa ser cancelada.',
      );
    }
    if (invoice.status !== 'authorized' || !invoice.ref) {
      throw new ConflictError('Só uma nota autorizada pode receber carta de correção.');
    }

    const token = await this.getToken(store.id, invoice);
    const { number } = await this.provider
      .correct(invoice.environment, token, invoice.ref, text)
      .catch((error: unknown) => {
        throw toHttpError(error, 'A SEFAZ não aceitou a carta de correção');
      });
    return this.repository.addCorrection(id, [
      ...invoice.corrections,
      { number, text, createdAt: this.now().toISOString() },
    ]);
  }

  async invalidateNumbers(
    userId: string,
    input: InutilizationBody,
  ): Promise<{ message: string | null }> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    const settings = await this.getSettings(store.id);
    const token = this.tokenFor(settings, settings.environment);
    if (!token) throw this.setupRequired();
    try {
      return await this.provider.invalidateNumbers(settings.environment, token, input.model, {
        cnpj: settings.cnpj,
        series: input.series,
        from: input.from,
        to: input.to,
        reason: input.reason,
      });
    } catch (error) {
      throw toHttpError(error, 'A SEFAZ não aceitou a inutilização');
    }
  }

  // --- Arquivos --------------------------------------------------------------

  async getDanfe(userId: string, id: string): Promise<FileResult> {
    this.assertAvailable();
    const store = await this.getStore(userId);
    const invoice = await this.getInvoice(store.id, id);
    if (!invoice.danfePath || (invoice.status !== 'authorized' && invoice.status !== 'cancelled')) {
      throw new ConflictError('Esta nota não tem DANFE para imprimir.');
    }
    const token = await this.getToken(store.id, invoice);
    const file = await this.provider
      .download(invoice.environment, token, invoice.danfePath)
      .catch((error: unknown) => {
        throw toHttpError(error);
      });
    const isPdf = invoice.danfePath.toLowerCase().endsWith('.pdf');
    return {
      filename: `danfe-${invoice.accessKey ?? invoice.id}.${isPdf ? 'pdf' : 'html'}`,
      contentType: isPdf ? 'application/pdf' : 'text/html; charset=utf-8',
      body: file.body,
    };
  }

  async getXml(userId: string, id: string): Promise<FileResult> {
    const store = await this.getStore(userId);
    const invoice = await this.getInvoice(store.id, id);
    if (invoice.status !== 'authorized' && invoice.status !== 'cancelled') {
      throw new ConflictError('Esta nota não foi autorizada, então não tem XML.');
    }

    let xml = await this.repository.getXml(store.id, id);
    if (!xml && invoice.xmlPath) {
      this.assertAvailable();
      const token = await this.getToken(store.id, invoice);
      const file = await this.provider
        .download(invoice.environment, token, invoice.xmlPath)
        .catch((error: unknown) => {
          throw toHttpError(error);
        });
      xml = file.body.toString('utf8');
      await this.repository.saveXml(id, xml);
    }
    if (!xml) throw new NotFoundError('O XML desta nota não está disponível.');
    return {
      filename: `${invoice.accessKey ?? invoice.id}.xml`,
      contentType: 'application/xml; charset=utf-8',
      body: Buffer.from(xml, 'utf8'),
    };
  }

  // Pacote do mês para o contador: os XMLs autorizados, os de cancelamento e um resumo em CSV.
  async exportMonth(userId: string, query: ExportQuery): Promise<FileResult> {
    const store = await this.getStore(userId);
    const { from, to } = monthRange(query.month);
    const rows = await this.repository.listForExport(store.id, query.environment, from, to);
    if (rows.length === 0) throw new NotFoundError('Nenhuma nota autorizada nesse mês.');

    const settings = await this.repository.getSettings(store.id);
    const token = settings ? this.tokenFor(settings, query.environment) : null;
    const files: ZipFile[] = [];
    for (const row of rows) {
      let xml = row.xml;
      if (!xml && row.xmlPath && token) {
        xml = await this.provider
          .download(query.environment, token, row.xmlPath)
          .then((file) => file.body.toString('utf8'))
          .catch(() => null);
        if (xml) await this.repository.saveXml(row.id, xml);
      }
      // Um pacote faltando XML em silêncio faria o contador declarar a menos.
      if (!xml) {
        throw new AppError(
          `Não conseguimos obter o XML da nota da venda #${row.saleNumber} agora. Tente de novo em instantes.`,
          502,
          'FISCAL_PROVIDER_UNAVAILABLE',
        );
      }
      const name = row.accessKey ?? row.id;
      files.push({ name: `${row.model}/${name}.xml`, content: Buffer.from(xml, 'utf8') });
      if (row.cancelXml) {
        files.push({
          name: `${row.model}/cancelamentos/${name}-cancelamento.xml`,
          content: Buffer.from(row.cancelXml, 'utf8'),
        });
      }
    }
    files.push({ name: 'resumo.csv', content: buildSummaryCsv(rows) });

    return {
      filename: `notas-${query.month}.zip`,
      contentType: 'application/zip',
      body: createZip(files, this.now()),
    };
  }

  // --- Internos --------------------------------------------------------------

  private async getStore(userId: string): Promise<Store> {
    const store = await this.stores.findByUserId(userId);
    if (!store) throw new NotFoundError('Você ainda não possui uma loja.');
    return store;
  }

  private async getSettings(storeId: string): Promise<FiscalSettings> {
    const settings = await this.repository.getSettings(storeId);
    if (!settings || settings.providerCompanyId === null) throw this.setupRequired();
    return settings;
  }

  private async getToken(storeId: string, invoice: FiscalInvoice): Promise<string> {
    const token = this.tokenFor(await this.getSettings(storeId), invoice.environment);
    if (!token) throw this.setupRequired();
    return token;
  }

  private async getInvoice(storeId: string, id: string): Promise<FiscalInvoice> {
    const invoice = await this.repository.findInvoice(storeId, id);
    if (!invoice) throw new NotFoundError('Nota fiscal não encontrada.');
    return invoice;
  }

  private setupRequired(): AppError {
    return new AppError(
      'Conclua a configuração fiscal da loja primeiro.',
      409,
      'FISCAL_SETUP_REQUIRED',
    );
  }

  private assertAvailable(): void {
    if (!this.isAvailable()) {
      throw new AppError(
        'A emissão de notas fiscais ainda não está disponível.',
        503,
        'FISCAL_NOT_CONFIGURED',
      );
    }
  }

  private assertPlan(store: Store): void {
    if (!FISCAL_PLANS.includes(store.plan)) {
      throw new PlanLimitError('A emissão de notas fiscais faz parte do plano Pro.');
    }
  }

  private assertIcmsMatchesRegime(settings: FiscalSettings, code: string): void {
    const allowed = icmsCodesFor(settings.regime);
    if (!allowed.includes(code)) {
      throw new AppError(
        `O código de ICMS ${code} não serve para o regime da sua empresa. Use ${allowed.join(', ')}.`,
        400,
        'ICMS_CODE_MISMATCH',
      );
    }
  }
}

export const fiscalService = new FiscalService();
