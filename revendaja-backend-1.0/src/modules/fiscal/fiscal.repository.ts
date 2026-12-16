import type { Prisma } from '@prisma/client';
import { isUniqueViolation } from '../../database/errors';
import { prisma } from '../../database/prisma';
import type {
  CardPaymentCode,
  CompanyProfile,
  Correction,
  FiscalDocumentModel,
  FiscalEnvironment,
  FiscalInvoice,
  FiscalInvoiceStatus,
  FiscalPreferences,
  FiscalSettings,
  ProductFiscalData,
  Recipient,
  SaleForInvoice,
  TaxProfile,
  TaxProfileData,
} from './fiscal.types';

// Tempo que uma instância "segura" uma nota enquanto fala com o emissor. Passou disso, outra pode pegar.
const LOCK_MS = 2 * 60_000;

// Nota "viva": ocupa a venda (`activeSaleId`), que por isso não pode ser apagada, editada nem cancelada.
const ALIVE: FiscalInvoiceStatus[] = ['pending', 'processing', 'authorized'];

type SettingsRow = Prisma.FiscalSettingsGetPayload<Record<string, never>>;
type ProfileRow = Prisma.FiscalTaxProfileGetPayload<Record<string, never>>;

// Os XMLs ficam de fora das leituras comuns: só são carregados no download e na exportação.
const INVOICE_SELECT = {
  id: true,
  storeId: true,
  saleId: true,
  saleNumber: true,
  cnpj: true,
  model: true,
  environment: true,
  status: true,
  ref: true,
  attempt: true,
  total: true,
  recipient: true,
  automatic: true,
  message: true,
  sefazStatus: true,
  accessKey: true,
  number: true,
  series: true,
  danfePath: true,
  xmlPath: true,
  authorizedAt: true,
  cancelledAt: true,
  cancelReason: true,
  corrections: true,
  createdAt: true,
} satisfies Prisma.FiscalInvoiceSelect;

type InvoiceRow = Prisma.FiscalInvoiceGetPayload<{ select: typeof INVOICE_SELECT }>;

function mapSettings(row: SettingsRow): FiscalSettings {
  return {
    storeId: row.storeId,
    cnpj: row.cnpj,
    legalName: row.legalName,
    tradeName: row.tradeName,
    stateRegistration: row.stateRegistration,
    regime: row.regime,
    email: row.email,
    phone: row.phone,
    zipCode: row.zipCode,
    street: row.street,
    number: row.number,
    complement: row.complement,
    district: row.district,
    city: row.city,
    state: row.state,
    providerCompanyId: row.providerCompanyId,
    tokenProduction: row.tokenProduction,
    tokenHomologation: row.tokenHomologation,
    certificateExpiresAt: row.certificateExpiresAt,
    hasCscProduction: row.hasCscProduction,
    hasCscHomologation: row.hasCscHomologation,
    environment: row.environment,
    autoEmit: row.autoEmit,
    defaultModel: row.defaultModel,
    printFormat: row.printFormat,
    cardPaymentCode: row.cardPaymentCode as CardPaymentCode,
    ibsCbsEnabled: row.ibsCbsEnabled,
    cbsRate: row.cbsRate.toNumber(),
    ibsStateRate: row.ibsStateRate.toNumber(),
    ibsCityRate: row.ibsCityRate.toNumber(),
  };
}

function mapProfile(row: ProfileRow): TaxProfile {
  return {
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
    ncm: row.ncm,
    cest: row.cest,
    origin: row.origin,
    cfop: row.cfop,
    cfopInterstate: row.cfopInterstate,
    icmsCode: row.icmsCode,
    icmsRate: row.icmsRate.toNumber(),
    pisCode: row.pisCode,
    pisRate: row.pisRate.toNumber(),
    cofinsCode: row.cofinsCode,
    cofinsRate: row.cofinsRate.toNumber(),
    ibsCbsCode: row.ibsCbsCode,
    ibsCbsClass: row.ibsCbsClass,
    unit: row.unit,
  };
}

function mapInvoice(row: InvoiceRow): FiscalInvoice {
  return {
    ...row,
    total: row.total.toNumber(),
    recipient: (row.recipient as unknown as Recipient | null) ?? null,
    corrections: (row.corrections as unknown as Correction[] | null) ?? [],
  };
}

export interface InvoiceRequest {
  storeId: string;
  saleId: string;
  saleNumber: number;
  total: number;
  cnpj: string;
  model: FiscalDocumentModel;
  environment: FiscalEnvironment;
  recipient: Recipient | null;
  automatic: boolean;
}

export type RequestInvoiceResult =
  | { kind: 'queued'; invoice: FiscalInvoice }
  // A venda já tem uma nota viva (inclusive uma criada por outra chamada no mesmo instante).
  | { kind: 'already_active' };

export interface InvoiceListFilter {
  status?: FiscalInvoiceStatus;
  model?: FiscalDocumentModel;
  page: number;
  pageSize: number;
}

export interface FiscalProductRow {
  id: string;
  name: string;
  image: string | null;
  ncm: string | null;
  cest: string | null;
  profileId: string | null;
}

export interface SaleWithoutInvoice {
  id: string;
  number: number;
  customerName: string;
  total: number;
  createdAt: Date;
}

export interface ExportRow {
  id: string;
  saleNumber: number;
  model: FiscalDocumentModel;
  environment: FiscalEnvironment;
  status: FiscalInvoiceStatus;
  ref: string | null;
  total: number;
  recipient: Recipient | null;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  xmlPath: string | null;
  xml: string | null;
  cancelXml: string | null;
  authorizedAt: Date | null;
}

interface InvoicePatch {
  status?: FiscalInvoiceStatus;
  ref?: string | null;
  message?: string | null;
  sefazStatus?: string | null;
  accessKey?: string | null;
  number?: string | null;
  series?: string | null;
  danfePath?: string | null;
  xmlPath?: string | null;
  xml?: string | null;
  cancelXml?: string | null;
  authorizedAt?: Date | null;
  cancelledAt?: Date | null;
  cancelReason?: string | null;
  nextCheckAt?: Date | null;
}

export const fiscalRepository = {
  // --- Configurações -----------------------------------------------------------

  async getSettings(storeId: string): Promise<FiscalSettings | null> {
    const row = await prisma.fiscalSettings.findUnique({ where: { storeId } });
    return row ? mapSettings(row) : null;
  },

  async findOwnerId(storeId: string): Promise<string | null> {
    const row = await prisma.store.findUnique({ where: { id: storeId }, select: { userId: true } });
    return row?.userId ?? null;
  },

  // Reserva o CNPJ para a loja ANTES de falar com o emissor: o índice único decide se duas lojas
  // tentarem o mesmo ao mesmo tempo. Devolve false se outra loja já o tem.
  async claimCnpj(storeId: string, company: CompanyProfile): Promise<boolean> {
    try {
      await prisma.fiscalSettings.create({ data: { storeId, ...company } });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  },

  async releaseCnpjClaim(storeId: string): Promise<void> {
    await prisma.fiscalSettings.deleteMany({ where: { storeId, providerCompanyId: null } });
  },

  async saveRegistration(
    storeId: string,
    data: CompanyProfile & {
      providerCompanyId: number;
      tokenProduction: string;
      tokenHomologation: string;
      certificateExpiresAt: Date | null;
      hasCscProduction: boolean;
      hasCscHomologation: boolean;
    },
  ): Promise<FiscalSettings> {
    const row = await prisma.fiscalSettings.update({ where: { storeId }, data });
    return mapSettings(row);
  },

  async updatePreferences(
    storeId: string,
    changes: Partial<FiscalPreferences>,
  ): Promise<FiscalSettings> {
    const row = await prisma.fiscalSettings.update({ where: { storeId }, data: changes });
    return mapSettings(row);
  },

  // --- Grupos tributários ------------------------------------------------------

  async listProfiles(storeId: string): Promise<TaxProfile[]> {
    const rows = await prisma.fiscalTaxProfile.findMany({
      where: { storeId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return rows.map(mapProfile);
  },

  // Só um grupo é o padrão: marcar um desmarca os outros, na mesma transação.
  async createProfile(storeId: string, data: TaxProfileData): Promise<TaxProfile | 'name_taken'> {
    try {
      return await prisma.$transaction(async (tx) => {
        if (data.isDefault) {
          await tx.fiscalTaxProfile.updateMany({
            where: { storeId, isDefault: true },
            data: { isDefault: false },
          });
        }
        return mapProfile(await tx.fiscalTaxProfile.create({ data: { storeId, ...data } }));
      });
    } catch (error) {
      if (isUniqueViolation(error)) return 'name_taken';
      throw error;
    }
  },

  async updateProfile(
    storeId: string,
    id: string,
    data: TaxProfileData,
  ): Promise<TaxProfile | 'name_taken' | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const owned = await tx.fiscalTaxProfile.findFirst({
          where: { id, storeId },
          select: { id: true },
        });
        if (!owned) return null;
        if (data.isDefault) {
          await tx.fiscalTaxProfile.updateMany({
            where: { storeId, isDefault: true, id: { not: id } },
            data: { isDefault: false },
          });
        }
        return mapProfile(await tx.fiscalTaxProfile.update({ where: { id }, data }));
      });
    } catch (error) {
      if (isUniqueViolation(error)) return 'name_taken';
      throw error;
    }
  },

  async deleteProfile(storeId: string, id: string): Promise<boolean> {
    const { count } = await prisma.fiscalTaxProfile.deleteMany({ where: { id, storeId } });
    return count === 1;
  },

  // --- Dados fiscais dos produtos ----------------------------------------------

  async listProducts(
    storeId: string,
    filter: { search?: string; page: number; pageSize: number },
  ): Promise<{ items: FiscalProductRow[]; total: number }> {
    const contains = filter.search
      ? { contains: filter.search, mode: 'insensitive' as const }
      : null;
    const where: Prisma.StoreProductWhereInput = {
      storeId,
      ...(contains ? { OR: [{ name: contains }, { product: { name: contains } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.storeProduct.findMany({
        where,
        select: {
          id: true,
          name: true,
          image: true,
          ncm: true,
          cest: true,
          fiscalProfileId: true,
          product: { select: { name: true, productImageSm: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      prisma.storeProduct.count({ where }),
    ]);
    return {
      total,
      items: rows.map((row) => ({
        id: row.id,
        name: row.product?.name ?? row.name ?? '',
        image: row.product?.productImageSm ?? row.image,
        ncm: row.ncm,
        cest: row.cest,
        profileId: row.fiscalProfileId,
      })),
    };
  },

  async updateProducts(
    storeId: string,
    ids: string[],
    changes: { ncm?: string | null; cest?: string | null; profileId?: string | null },
  ): Promise<number> {
    const { count } = await prisma.storeProduct.updateMany({
      where: { storeId, id: { in: ids } },
      data: {
        ...(changes.ncm !== undefined ? { ncm: changes.ncm } : {}),
        ...(changes.cest !== undefined ? { cest: changes.cest } : {}),
        ...(changes.profileId !== undefined ? { fiscalProfileId: changes.profileId } : {}),
      },
    });
    return count;
  },

  async loadProductFiscalData(
    storeId: string,
    ids: string[],
  ): Promise<Map<string, ProductFiscalData>> {
    const rows = await prisma.storeProduct.findMany({
      where: { storeId, id: { in: ids } },
      select: {
        id: true,
        price: true,
        ncm: true,
        cest: true,
        fiscalProfileId: true,
        product: { select: { barCode: true } },
      },
    });
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          price: row.price.toNumber(),
          barCode: row.product?.barCode ?? null,
          ncm: row.ncm,
          cest: row.cest,
          profileId: row.fiscalProfileId,
        },
      ]),
    );
  },

  // --- Vendas ------------------------------------------------------------------

  async loadSale(storeId: string, saleId: string): Promise<SaleForInvoice | null> {
    const row = await prisma.sale.findFirst({
      where: { id: saleId, storeId },
      include: {
        items: {
          orderBy: [{ productName: 'asc' }, { id: 'asc' }],
          include: { components: { orderBy: [{ componentName: 'asc' }, { id: 'asc' }] } },
        },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      source: row.source,
      paymentMethod: row.paymentMethod,
      installments: row.installments,
      total: row.total.toNumber(),
      discount: row.discount.toNumber(),
      fulfillment: row.fulfillment,
      items: row.items.map((item) => ({
        storeProductId: item.storeProductId,
        name: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toNumber(),
        components: item.components.map((component) => ({
          storeProductId: component.componentStoreProductId,
          name: component.componentName,
          quantity: component.quantity,
        })),
      })),
    };
  },

  async listSalesWithoutInvoice(
    storeId: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: SaleWithoutInvoice[]; total: number }> {
    const where: Prisma.SaleWhereInput = {
      storeId,
      status: 'paid',
      fiscalInvoices: { none: { status: { in: ALIVE } } },
    };
    const [rows, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        select: { id: true, number: true, customerName: true, total: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.sale.count({ where }),
    ]);
    return { total, items: rows.map((row) => ({ ...row, total: row.total.toNumber() })) };
  },

  // --- Notas -------------------------------------------------------------------

  // Coloca uma nota na fila para a venda. Uma tentativa anterior que não saiu (recusada ou faltando
  // dado) é reaproveitada, com referência nova; notas canceladas e denegadas ficam como estão.
  async requestInvoice(request: InvoiceRequest): Promise<RequestInvoiceResult> {
    const data = {
      status: 'pending' as const,
      activeSaleId: request.saleId,
      saleNumber: request.saleNumber,
      total: request.total,
      cnpj: request.cnpj,
      model: request.model,
      environment: request.environment,
      recipient: (request.recipient ?? undefined) as Prisma.InputJsonValue | undefined,
      automatic: request.automatic,
      nextCheckAt: new Date(),
    };
    try {
      const reusable = await prisma.fiscalInvoice.findFirst({
        where: {
          storeId: request.storeId,
          saleId: request.saleId,
          status: { in: ['action_required', 'rejected'] },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true },
      });
      if (reusable) {
        const { count } = await prisma.fiscalInvoice.updateMany({
          // O status no `where`: se outra chamada já reaproveitou esta linha, esta não faz nada.
          where: { id: reusable.id, status: reusable.status },
          data: {
            ...data,
            ref: null,
            attempt: { increment: 1 },
            message: null,
            sefazStatus: null,
            lockedUntil: null,
          },
        });
        if (count === 0) return { kind: 'already_active' };
        const row = await prisma.fiscalInvoice.findUniqueOrThrow({
          where: { id: reusable.id },
          select: INVOICE_SELECT,
        });
        return { kind: 'queued', invoice: mapInvoice(row) };
      }
      const row = await prisma.fiscalInvoice.create({
        data: { storeId: request.storeId, saleId: request.saleId, ...data },
        select: INVOICE_SELECT,
      });
      return { kind: 'queued', invoice: mapInvoice(row) };
    } catch (error) {
      if (isUniqueViolation(error)) return { kind: 'already_active' };
      throw error;
    }
  },

  async saleHasInvoices(storeId: string, saleId: string): Promise<boolean> {
    const row = await prisma.fiscalInvoice.findFirst({
      where: { storeId, saleId },
      select: { id: true },
    });
    return row !== null;
  },

  async findInvoice(storeId: string, id: string): Promise<FiscalInvoice | null> {
    const row = await prisma.fiscalInvoice.findFirst({
      where: { id, storeId },
      select: INVOICE_SELECT,
    });
    return row ? mapInvoice(row) : null;
  },

  async listInvoices(
    storeId: string,
    filter: InvoiceListFilter,
  ): Promise<{ items: FiscalInvoice[]; total: number }> {
    const where: Prisma.FiscalInvoiceWhereInput = {
      storeId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.model ? { model: filter.model } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.fiscalInvoice.findMany({
        where,
        select: INVOICE_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      prisma.fiscalInvoice.count({ where }),
    ]);
    return { items: rows.map(mapInvoice), total };
  },

  async listSaleInvoices(storeId: string, saleId: string): Promise<FiscalInvoice[]> {
    const rows = await prisma.fiscalInvoice.findMany({
      where: { storeId, saleId },
      select: INVOICE_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(mapInvoice);
  },

  // Pega a nota para processar, se ninguém mais estiver com ela. O UPDATE condicional é a trava.
  async claim(id: string, now: Date): Promise<FiscalInvoice | null> {
    const { count } = await prisma.fiscalInvoice.updateMany({
      where: {
        id,
        status: { in: ['pending', 'processing'] },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
    });
    if (count === 0) return null;
    const row = await prisma.fiscalInvoice.findUnique({ where: { id }, select: INVOICE_SELECT });
    return row ? mapInvoice(row) : null;
  },

  async findDueIds(now: Date, limit: number): Promise<string[]> {
    const rows = await prisma.fiscalInvoice.findMany({
      where: {
        status: { in: ['pending', 'processing'] },
        AND: [
          { OR: [{ nextCheckAt: null }, { nextCheckAt: { lte: now } }] },
          { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        ],
      },
      select: { id: true },
      orderBy: { nextCheckAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => row.id);
  },

  // Grava o resultado de uma etapa e solta a trava. Nota que deixou de estar viva libera a venda.
  async update(id: string, patch: InvoicePatch): Promise<FiscalInvoice> {
    const releasesSale = patch.status !== undefined && !ALIVE.includes(patch.status);
    const row = await prisma.fiscalInvoice.update({
      where: { id },
      data: { ...patch, lockedUntil: null, ...(releasesSale ? { activeSaleId: null } : {}) },
      select: INVOICE_SELECT,
    });
    return mapInvoice(row);
  },

  // Grava a referência da tentativa SEM soltar a trava: acontece logo antes de chamar o emissor.
  async markSending(id: string, ref: string): Promise<void> {
    await prisma.fiscalInvoice.update({ where: { id }, data: { status: 'processing', ref } });
  },

  async addCorrection(id: string, corrections: Correction[]): Promise<FiscalInvoice> {
    const row = await prisma.fiscalInvoice.update({
      where: { id },
      data: { corrections: corrections as unknown as Prisma.InputJsonValue },
      select: INVOICE_SELECT,
    });
    return mapInvoice(row);
  },

  async getXml(storeId: string, id: string): Promise<string | null> {
    const row = await prisma.fiscalInvoice.findFirst({
      where: { id, storeId },
      select: { xml: true },
    });
    return row?.xml ?? null;
  },

  async saveXml(id: string, xml: string): Promise<void> {
    await prisma.fiscalInvoice.update({ where: { id }, data: { xml } });
  },

  async listForExport(
    storeId: string,
    environment: FiscalEnvironment,
    from: Date,
    to: Date,
  ): Promise<ExportRow[]> {
    const rows = await prisma.fiscalInvoice.findMany({
      where: {
        storeId,
        environment,
        status: { in: ['authorized', 'cancelled'] },
        authorizedAt: { gte: from, lt: to },
      },
      select: {
        id: true,
        saleNumber: true,
        model: true,
        environment: true,
        status: true,
        ref: true,
        total: true,
        recipient: true,
        accessKey: true,
        number: true,
        series: true,
        xmlPath: true,
        xml: true,
        cancelXml: true,
        authorizedAt: true,
      },
      orderBy: [{ authorizedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      ...row,
      total: row.total.toNumber(),
      recipient: (row.recipient as unknown as Recipient | null) ?? null,
    }));
  },
};

export type FiscalRepository = typeof fiscalRepository;
