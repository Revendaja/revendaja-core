import { request, requestBlob } from './http';
import { buildQuery } from '../utils/dates';
import type {
  FiscalEnvironment,
  FiscalInvoice,
  FiscalInvoiceStatus,
  FiscalModel,
  FiscalOverview,
  FiscalPreferences,
  FiscalProduct,
  FiscalRecipient,
  FiscalSettings,
  Paginated,
  SaleWithoutInvoice,
  SaveFiscalCompanyInput,
  TaxProfile,
  TaxProfileInput,
} from './types';

// Chamadas que esperam o emissor (e, atrás dele, a SEFAZ) podem levar bem mais que o padrão de 20 s.
const PROVIDER_TIMEOUT_MS = 60000;

export function getFiscalOverview() {
  return request<FiscalOverview>('/fiscal/settings', { auth: true });
}

export function saveFiscalCompany(input: SaveFiscalCompanyInput) {
  return request<FiscalSettings>('/fiscal/settings/company', {
    method: 'PUT',
    body: input,
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

// `confirmProduction` é exigido pela API para passar de testes para produção.
export function updateFiscalPreferences(changes: Partial<FiscalPreferences> & { confirmProduction?: boolean }) {
  return request<FiscalSettings>('/fiscal/settings', { method: 'PATCH', body: changes, auth: true });
}

export function listTaxProfiles() {
  return request<{ items: TaxProfile[] }>('/fiscal/tax-profiles', { auth: true });
}

export function createTaxProfile(input: TaxProfileInput) {
  return request<TaxProfile>('/fiscal/tax-profiles', { method: 'POST', body: input, auth: true });
}

export function updateTaxProfile(id: string, input: TaxProfileInput) {
  return request<TaxProfile>(`/fiscal/tax-profiles/${id}`, { method: 'PUT', body: input, auth: true });
}

export function deleteTaxProfile(id: string) {
  return request<null>(`/fiscal/tax-profiles/${id}`, { method: 'DELETE', auth: true });
}

export function listFiscalProducts(page: number, search: string) {
  const query = buildQuery({ page, pageSize: 20, search: search || undefined });
  return request<Paginated<FiscalProduct>>(`/fiscal/products${query}`, { auth: true });
}

// Campo ausente não muda; `null` limpa.
export function updateFiscalProducts(
  ids: string[],
  changes: { ncm?: string | null; cest?: string | null; profileId?: string | null },
) {
  return request<{ updated: number }>('/fiscal/products', { method: 'PATCH', body: { ids, ...changes }, auth: true });
}

export function listInvoices(page: number, status?: FiscalInvoiceStatus) {
  const query = buildQuery({ page, status });
  return request<Paginated<FiscalInvoice>>(`/fiscal/invoices${query}`, { auth: true });
}

export function listSaleInvoices(saleId: string) {
  return request<{ items: FiscalInvoice[] }>(`/fiscal/sales/${saleId}/invoices`, { auth: true });
}

export function listSalesWithoutInvoice(page: number) {
  const query = buildQuery({ page });
  return request<Paginated<SaleWithoutInvoice>>(`/fiscal/sales-without-invoice${query}`, { auth: true });
}

export function requestInvoice(input: { saleId: string; model: FiscalModel; recipient: FiscalRecipient | null }) {
  return request<FiscalInvoice>('/fiscal/invoices', {
    method: 'POST',
    body: input,
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

export function requestInvoicesInBulk(saleIds: string[]) {
  return request<{ queued: number; skipped: number }>('/fiscal/invoices/bulk', {
    method: 'POST',
    body: { saleIds },
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

export function refreshInvoice(id: string) {
  return request<FiscalInvoice>(`/fiscal/invoices/${id}/refresh`, {
    method: 'POST',
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

export function cancelInvoice(id: string, reason: string) {
  return request<FiscalInvoice>(`/fiscal/invoices/${id}/cancel`, {
    method: 'POST',
    body: { reason },
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

export function addInvoiceCorrection(id: string, text: string) {
  return request<FiscalInvoice>(`/fiscal/invoices/${id}/correction`, {
    method: 'POST',
    body: { text },
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

export function invalidateNumbers(input: { model: FiscalModel; series: string; from: number; to: number; reason: string }) {
  return request<{ message: string | null }>('/fiscal/inutilizations', {
    method: 'POST',
    body: input,
    auth: true,
    timeoutMs: PROVIDER_TIMEOUT_MS,
  });
}

export function getInvoiceDanfe(id: string) {
  return requestBlob(`/fiscal/invoices/${id}/danfe`);
}

export function getInvoiceXml(id: string) {
  return requestBlob(`/fiscal/invoices/${id}/xml`);
}

// `month` no formato AAAA-MM. O pacote pode demorar: o servidor busca no emissor o XML que faltar.
export function getMonthlyExport(month: string, environment: FiscalEnvironment) {
  return requestBlob(`/fiscal/export${buildQuery({ month, environment })}`, 120000);
}
