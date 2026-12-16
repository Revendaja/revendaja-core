import { z } from 'zod';
import { UFS, normalizeDocument } from './fiscal.documents';
import { CSOSN_CODES, ICMS_CST_CODES, PIS_COFINS_CODES } from './fiscal.payload';

const digits = (value: string) => value.replace(/\D/g, '');
const text = (max: number) => z.string().trim().min(1).max(max);
// Texto opcional: vazio vira null.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

const documentModelSchema = z.enum(['nfce', 'nfe']);
const environmentSchema = z.enum(['homologacao', 'producao']);
const regimeSchema = z.enum(['simples_nacional', 'simples_excesso', 'regime_normal', 'mei']);
const invoiceStatusSchema = z.enum([
  'pending',
  'action_required',
  'processing',
  'authorized',
  'rejected',
  'denied',
  'cancelled',
]);
const rateSchema = z.number().min(0).max(100);

const zipCodeSchema = z
  .string()
  .transform(digits)
  .pipe(z.string().regex(/^\d{8}$/, 'CEP deve ter 8 números.'));

const addressSchema = z.object({
  zipCode: zipCodeSchema,
  street: text(60),
  number: text(60),
  complement: optionalText(60),
  district: text(60),
  city: text(60),
  state: z.enum(UFS),
});

// O CPF/CNPJ é conferido ao montar a nota (a loja vê o motivo na venda), aqui só perde a máscara.
export const recipientSchema = z.object({
  document: z
    .string()
    .max(20)
    .nullish()
    .transform((value) => (value ? normalizeDocument(value) || null : null)),
  name: optionalText(60),
  email: z
    .union([z.literal(''), z.email().max(120)])
    .nullish()
    .transform((value) => value || null),
  address: addressSchema.nullish().transform((value) => value ?? null),
});

// Escolha de nota feita na tela de nova venda. Sem o campo, vale a emissão automática da loja.
export const saleInvoiceChoiceSchema = z.object({
  model: z.enum(['none', 'nfce', 'nfe']),
  recipient: recipientSchema.nullish(),
});

// --- Configuração ------------------------------------------------------------

const cscSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^\d{1,6}$/, 'O ID do CSC tem até 6 números.'),
  code: text(100),
});

const numberingSchema = z.object({
  series: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/),
  nextNumber: z.number().int().min(1).max(999_999_999),
});

export const saveCompanySchema = z.object({
  company: addressSchema.extend({
    cnpj: z.string().max(20).transform(normalizeDocument),
    legalName: text(60),
    tradeName: optionalText(60),
    stateRegistration: z.string().transform(normalizeDocument).pipe(z.string().min(2).max(14)),
    regime: regimeSchema,
    email: z
      .union([z.literal(''), z.email().max(120)])
      .nullish()
      .transform((value) => value || null),
    phone: z
      .string()
      .max(20)
      .nullish()
      .transform((value) => (value ? digits(value) || null : null)),
  }),
  certificate: z
    .object({
      base64: z.base64().max(200_000),
      password: z.string().min(1).max(200),
    })
    .nullish(),
  cscProduction: cscSchema.nullish(),
  cscHomologation: cscSchema.nullish(),
  numbering: z
    .object({ nfce: numberingSchema.nullish(), nfe: numberingSchema.nullish() })
    .nullish(),
});

export const updatePreferencesSchema = z
  .object({
    environment: environmentSchema,
    autoEmit: z.boolean(),
    defaultModel: documentModelSchema,
    printFormat: z.enum(['mm80', 'mm58', 'a4']),
    cardPaymentCode: z.enum(['03', '04']),
    ibsCbsEnabled: z.boolean(),
    cbsRate: rateSchema,
    ibsStateRate: rateSchema,
    ibsCityRate: rateSchema,
  })
  .partial()
  .extend({
    // Exigido para passar de testes para produção: dali em diante as notas valem de verdade.
    confirmProduction: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).some((key) => key !== 'confirmProduction'), {
    message: 'Informe ao menos um campo para alterar.',
  });

const settingsResponseSchema = z.object({
  cnpj: z.string(),
  legalName: z.string(),
  tradeName: z.string().nullable(),
  stateRegistration: z.string(),
  regime: regimeSchema,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  zipCode: z.string(),
  street: z.string(),
  number: z.string(),
  complement: z.string().nullable(),
  district: z.string(),
  city: z.string(),
  state: z.string(),
  certificateExpiresAt: z.date().nullable(),
  hasCscProduction: z.boolean(),
  hasCscHomologation: z.boolean(),
  environment: environmentSchema,
  autoEmit: z.boolean(),
  defaultModel: documentModelSchema,
  printFormat: z.enum(['mm80', 'mm58', 'a4']),
  cardPaymentCode: z.enum(['03', '04']),
  ibsCbsEnabled: z.boolean(),
  cbsRate: z.number(),
  ibsStateRate: z.number(),
  ibsCityRate: z.number(),
});

export const overviewResponseSchema = z.object({
  // false = o servidor não tem o emissor configurado.
  available: z.boolean(),
  // false = o plano da loja não inclui emissão de nota.
  planAllowed: z.boolean(),
  // true = empresa cadastrada no emissor, dá para emitir.
  configured: z.boolean(),
  settings: settingsResponseSchema.nullable(),
});

export const settingsOnlyResponseSchema = settingsResponseSchema;

// --- Grupos tributários e produtos -------------------------------------------

const ncmSchema = z
  .string()
  .transform(digits)
  .pipe(z.string().regex(/^\d{8}$/, 'O NCM tem 8 números.'));
const cestSchema = z
  .string()
  .transform(digits)
  .pipe(z.string().regex(/^\d{7}$/, 'O CEST tem 7 números.'));

export const taxProfileSchema = z.object({
  name: text(60),
  isDefault: z.boolean().default(false),
  ncm: ncmSchema.nullish().transform((value) => value ?? null),
  cest: cestSchema.nullish().transform((value) => value ?? null),
  origin: z.number().int().min(0).max(8).default(0),
  cfop: z
    .string()
    .trim()
    .regex(/^5\d{3}$/, 'O CFOP de venda no estado começa com 5.'),
  cfopInterstate: z
    .string()
    .trim()
    .regex(/^6\d{3}$/, 'O CFOP de venda para outro estado começa com 6.'),
  icmsCode: z.enum([...CSOSN_CODES, ...ICMS_CST_CODES]),
  icmsRate: rateSchema.default(0),
  pisCode: z.enum(PIS_COFINS_CODES),
  pisRate: rateSchema.default(0),
  cofinsCode: z.enum(PIS_COFINS_CODES),
  cofinsRate: rateSchema.default(0),
  ibsCbsCode: z
    .string()
    .regex(/^\d{3}$/)
    .default('000'),
  ibsCbsClass: z
    .string()
    .regex(/^\d{6}$/)
    .default('000001'),
  unit: z.string().trim().toUpperCase().pipe(z.string().min(1).max(6)).default('UN'),
});

const taxProfileResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  ncm: z.string().nullable(),
  cest: z.string().nullable(),
  origin: z.number(),
  cfop: z.string(),
  cfopInterstate: z.string(),
  icmsCode: z.string(),
  icmsRate: z.number(),
  pisCode: z.string(),
  pisRate: z.number(),
  cofinsCode: z.string(),
  cofinsRate: z.number(),
  ibsCbsCode: z.string(),
  ibsCbsClass: z.string(),
  unit: z.string(),
});

export const taxProfileOnlyResponseSchema = taxProfileResponseSchema;
export const taxProfilesResponseSchema = z.object({ items: z.array(taxProfileResponseSchema) });

const paginationQuery = {
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
};

export const listFiscalProductsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  ...paginationQuery,
});

export const fiscalProductsResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      image: z.string().nullable(),
      ncm: z.string().nullable(),
      cest: z.string().nullable(),
      profileId: z.string().nullable(),
    }),
  ),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

export const updateFiscalProductsSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(500),
    // Ausente = não mexe. null = limpa (o produto volta a usar o que está no grupo).
    ncm: ncmSchema.nullable().optional(),
    cest: cestSchema.nullable().optional(),
    profileId: z.string().uuid().nullable().optional(),
  })
  .refine(
    (data) => data.ncm !== undefined || data.cest !== undefined || data.profileId !== undefined,
    { message: 'Informe ao menos um campo para alterar.' },
  );

export const updateFiscalProductsResponseSchema = z.object({ updated: z.number() });

// --- Notas -------------------------------------------------------------------

const invoiceResponseSchema = z.object({
  id: z.string(),
  saleId: z.string().nullable(),
  saleNumber: z.number(),
  model: documentModelSchema,
  environment: environmentSchema,
  status: invoiceStatusSchema,
  total: z.number(),
  message: z.string().nullable(),
  accessKey: z.string().nullable(),
  number: z.string().nullable(),
  series: z.string().nullable(),
  recipient: z
    .object({
      document: z.string().nullish(),
      name: z.string().nullish(),
      email: z.string().nullish(),
      address: z
        .object({
          zipCode: z.string(),
          street: z.string(),
          number: z.string(),
          complement: z.string().nullish(),
          district: z.string(),
          city: z.string(),
          state: z.string(),
        })
        .nullish(),
    })
    .nullable(),
  authorizedAt: z.date().nullable(),
  cancelledAt: z.date().nullable(),
  cancelReason: z.string().nullable(),
  corrections: z.array(
    z.object({ number: z.number().nullable(), text: z.string(), createdAt: z.string() }),
  ),
  createdAt: z.date(),
});

export const invoiceOnlyResponseSchema = invoiceResponseSchema;
export const invoicesResponseSchema = z.object({ items: z.array(invoiceResponseSchema) });
export const paginatedInvoicesResponseSchema = z.object({
  items: z.array(invoiceResponseSchema),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

export const listInvoicesQuerySchema = z.object({
  status: invoiceStatusSchema.optional(),
  model: documentModelSchema.optional(),
  ...paginationQuery,
});

export const requestInvoiceSchema = z.object({
  saleId: z.string().uuid(),
  model: documentModelSchema,
  recipient: recipientSchema.nullish(),
});

export const bulkInvoicesSchema = z.object({
  saleIds: z.array(z.string().uuid()).min(1).max(100),
});

export const bulkInvoicesResponseSchema = z.object({ queued: z.number(), skipped: z.number() });

export const salesWithoutInvoiceQuerySchema = z.object(paginationQuery);

export const salesWithoutInvoiceResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      number: z.number(),
      customerName: z.string(),
      total: z.number(),
      createdAt: z.date(),
    }),
  ),
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
});

export const idParamsSchema = z.object({ id: z.string().uuid() });
export const saleIdParamsSchema = z.object({ saleId: z.string().uuid() });

// A SEFAZ exige justificativa de 15 a 255 caracteres no cancelamento e na inutilização.
const reasonSchema = z.string().trim().min(15).max(255);

export const cancelInvoiceSchema = z.object({ reason: reasonSchema });
export const correctionSchema = z.object({ text: z.string().trim().min(15).max(1000) });

export const inutilizationSchema = z
  .object({
    model: documentModelSchema,
    series: z
      .string()
      .trim()
      .regex(/^\d{1,3}$/),
    from: z.number().int().min(1).max(999_999_999),
    to: z.number().int().min(1).max(999_999_999),
    reason: reasonSchema,
  })
  .refine((data) => data.from <= data.to, {
    message: 'O número inicial não pode ser maior que o final.',
    path: ['from'],
  });

export const inutilizationResponseSchema = z.object({ message: z.string().nullable() });

export const exportQuerySchema = z.object({
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Use o mês no formato AAAA-MM.'),
  environment: environmentSchema.default('producao'),
});

export type SaveCompanyInput = z.infer<typeof saveCompanySchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type TaxProfileInput = z.infer<typeof taxProfileSchema>;
export type ListFiscalProductsQuery = z.infer<typeof listFiscalProductsQuerySchema>;
export type UpdateFiscalProductsInput = z.infer<typeof updateFiscalProductsSchema>;
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
export type RequestInvoiceInput = z.infer<typeof requestInvoiceSchema>;
export type BulkInvoicesInput = z.infer<typeof bulkInvoicesSchema>;
export type SalesWithoutInvoiceQuery = z.infer<typeof salesWithoutInvoiceQuerySchema>;
export type InutilizationBody = z.infer<typeof inutilizationSchema>;
export type ExportQuery = z.infer<typeof exportQuerySchema>;
export type SaleInvoiceChoice = z.infer<typeof saleInvoiceChoiceSchema>;
