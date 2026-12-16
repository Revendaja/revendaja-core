// Modelo 65 (NFC-e, cupom ao consumidor) ou 55 (NF-e, nota completa).
export type FiscalDocumentModel = 'nfce' | 'nfe';
// `homologacao` é o ambiente de testes da SEFAZ: a nota não tem valor fiscal.
export type FiscalEnvironment = 'homologacao' | 'producao';
export type FiscalRegime = 'simples_nacional' | 'simples_excesso' | 'regime_normal' | 'mei';
export type FiscalPrintFormat = 'mm80' | 'mm58' | 'a4';
export type CardPaymentCode = '03' | '04';

export type FiscalInvoiceStatus =
  'pending' | 'action_required' | 'processing' | 'authorized' | 'rejected' | 'denied' | 'cancelled';

export interface RecipientAddress {
  zipCode: string;
  street: string;
  number: string;
  complement?: string | null;
  district: string;
  city: string;
  state: string;
}

// Quem recebe a nota. Tudo opcional: uma NFC-e de balcão pode sair sem identificar o cliente.
export interface Recipient {
  // CPF ou CNPJ, sem máscara.
  document?: string | null;
  name?: string | null;
  email?: string | null;
  address?: RecipientAddress | null;
}

export interface CompanyProfile {
  cnpj: string;
  legalName: string;
  tradeName: string | null;
  stateRegistration: string;
  regime: FiscalRegime;
  email: string | null;
  phone: string | null;
  zipCode: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
}

export interface FiscalPreferences {
  environment: FiscalEnvironment;
  autoEmit: boolean;
  defaultModel: FiscalDocumentModel;
  printFormat: FiscalPrintFormat;
  cardPaymentCode: CardPaymentCode;
  ibsCbsEnabled: boolean;
  // Alíquotas em %.
  cbsRate: number;
  ibsStateRate: number;
  ibsCityRate: number;
}

export interface FiscalSettings extends CompanyProfile, FiscalPreferences {
  storeId: string;
  providerCompanyId: number | null;
  // Cifrados (ver fiscal.crypto.ts). Nunca saem da API.
  tokenProduction: string | null;
  tokenHomologation: string | null;
  certificateExpiresAt: Date | null;
  hasCscProduction: boolean;
  hasCscHomologation: boolean;
}

// O que a API mostra das configurações: sem tokens nem ids do emissor.
export type PublicFiscalSettings = Omit<
  FiscalSettings,
  'storeId' | 'providerCompanyId' | 'tokenProduction' | 'tokenHomologation'
>;

export interface TaxProfileData {
  name: string;
  isDefault: boolean;
  ncm: string | null;
  cest: string | null;
  origin: number;
  cfop: string;
  cfopInterstate: string;
  icmsCode: string;
  icmsRate: number;
  pisCode: string;
  pisRate: number;
  cofinsCode: string;
  cofinsRate: number;
  ibsCbsCode: string;
  ibsCbsClass: string;
  unit: string;
}

export interface TaxProfile extends TaxProfileData {
  id: string;
}

export interface Correction {
  number: number | null;
  text: string;
  createdAt: string;
}

export interface FiscalInvoice {
  id: string;
  storeId: string | null;
  saleId: string | null;
  saleNumber: number;
  cnpj: string;
  model: FiscalDocumentModel;
  environment: FiscalEnvironment;
  status: FiscalInvoiceStatus;
  ref: string | null;
  attempt: number;
  total: number;
  recipient: Recipient | null;
  automatic: boolean;
  message: string | null;
  sefazStatus: string | null;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  danfePath: string | null;
  xmlPath: string | null;
  authorizedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  corrections: Correction[];
  createdAt: Date;
}

// A venda no formato que o montador da nota precisa.
export interface SaleForInvoice {
  id: string;
  number: number;
  status: 'paid' | 'pending' | 'cancelled';
  source: 'manual' | 'online';
  paymentMethod: 'pix' | 'card' | 'cash' | 'on_account';
  installments: number | null;
  total: number;
  discount: number;
  fulfillment: 'pickup' | 'delivery' | null;
  items: {
    storeProductId: string | null;
    name: string;
    quantity: number;
    unitPrice: number;
    // Preenchido quando o item é um kit: o que foi debitado do estoque (quantidades já totais).
    components: { storeProductId: string | null; name: string; quantity: number }[];
  }[];
}

export interface ProductFiscalData {
  id: string;
  price: number;
  barCode: string | null;
  ncm: string | null;
  cest: string | null;
  profileId: string | null;
}
