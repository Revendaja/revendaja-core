import type {
  FiscalInvoice,
  FiscalSettings,
  ProductFiscalData,
  SaleForInvoice,
  TaxProfile,
} from '../fiscal.types';

export const PRODUCT_A = '22222222-2222-4222-8222-222222222222';
export const PRODUCT_B = '33333333-3333-4333-8333-333333333333';
export const SALE_ID = '11111111-1111-4111-8111-111111111111';
export const INVOICE_ID = '77777777-7777-4777-8777-777777777777';

export function buildSettings(overrides: Partial<FiscalSettings> = {}): FiscalSettings {
  return {
    storeId: 'store-1',
    cnpj: '11222333000181',
    legalName: 'Ana Souza Cosmeticos LTDA',
    tradeName: 'Leal Perfumaria',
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
    providerCompanyId: 42,
    tokenProduction: 'cifrado-producao',
    tokenHomologation: 'cifrado-homologacao',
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
    ...overrides,
  };
}

export function buildProfile(overrides: Partial<TaxProfile> = {}): TaxProfile {
  return {
    id: 'profile-default',
    name: 'Perfumaria',
    isDefault: true,
    ncm: '33030010',
    cest: null,
    origin: 0,
    cfop: '5102',
    cfopInterstate: '6108',
    icmsCode: '102',
    icmsRate: 0,
    pisCode: '49',
    pisRate: 0,
    cofinsCode: '49',
    cofinsRate: 0,
    ibsCbsCode: '000',
    ibsCbsClass: '000001',
    unit: 'UN',
    ...overrides,
  };
}

export function buildSale(overrides: Partial<SaleForInvoice> = {}): SaleForInvoice {
  return {
    id: SALE_ID,
    number: 42,
    status: 'paid',
    source: 'manual',
    paymentMethod: 'pix',
    installments: null,
    total: 100,
    discount: 0,
    fulfillment: null,
    items: [
      {
        storeProductId: PRODUCT_A,
        name: 'Perfume Floral',
        quantity: 2,
        unitPrice: 50,
        components: [],
      },
    ],
    ...overrides,
  };
}

export function buildProduct(
  id: string,
  overrides: Partial<ProductFiscalData> = {},
): [string, ProductFiscalData] {
  return [
    id,
    { id, price: 50, barCode: null, ncm: null, cest: null, profileId: null, ...overrides },
  ];
}

export function buildInvoice(overrides: Partial<FiscalInvoice> = {}): FiscalInvoice {
  return {
    id: INVOICE_ID,
    storeId: 'store-1',
    saleId: SALE_ID,
    saleNumber: 42,
    cnpj: '11222333000181',
    model: 'nfce',
    environment: 'producao',
    status: 'pending',
    ref: null,
    attempt: 0,
    total: 100,
    recipient: null,
    automatic: false,
    message: null,
    sefazStatus: null,
    accessKey: null,
    number: null,
    series: null,
    danfePath: null,
    xmlPath: null,
    authorizedAt: null,
    cancelledAt: null,
    cancelReason: null,
    corrections: [],
    createdAt: new Date('2026-12-16T15:00:00.000Z'),
    ...overrides,
  };
}
