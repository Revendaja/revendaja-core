import { request } from './http';
import { buildQuery } from '../utils/dates';
import { uploadImage } from './storeProducts';
import type { CatalogProduct } from './types';

// Painel de administração (rotas /admin do backend, só para contas com papel `admin`). As datas
// chegam como texto ISO.

export type AdminPlanId = 'free' | 'starter' | 'premium';

export type AiTotals = {
  messages: number;
  transcriptions: number;
  inputTokens: number;
  outputTokens: number;
  storesUsing: number;
};

export type GmvWindow = {
  gross: number;
  paidSales: number;
  onlineSales: number;
  activeStores: number;
};

export type AdminOverview = {
  generatedAt: string;
  users: { total: number; verified: number; new7d: number; new30d: number };
  stores: {
    total: number;
    online: number;
    new7d: number;
    new30d: number;
    active30d: number;
    paying: number;
    byPlan: Record<AdminPlanId, number>;
  };
  subscriptions: {
    byStatus: Record<string, number>;
    cancelAtPeriodEnd: number;
    renewingIn7d: number;
  };
  gmv: { last30d: GmvWindow; previous30d: GmvWindow };
  weekly: { weekStart: string; newUsers: number; newStores: number; gmv: number }[];
  devices: { ios: number; android: number; unknown: number };
  catalog: { products: number; brands: number };
  ai: { period: string; previousPeriod: string; current: AiTotals; previous: AiTotals };
};

export type AdminStore = {
  id: string;
  storeName: string;
  handle: string;
  plan: AdminPlanId;
  isOnline: boolean;
  subscriptionStatus: string | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  createdAt: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  ownerWhatsapp: string | null;
  verified: boolean;
  products: number;
  sales30d: number;
  gmv30d: number;
  lastSaleAt: string | null;
  aiMessages: number;
  aiTokens: number;
};

export type AdminStoreSort = 'created' | 'gmv' | 'ai' | 'lastSale';

export type AdminStoresParams = {
  search?: string;
  plan?: AdminPlanId;
  sort: AdminStoreSort;
  page: number;
  pageSize: number;
};

export type AdminAi = {
  period: string;
  totals: AiTotals;
  history: (AiTotals & { period: string })[];
  // Consumo somado por plano (uso real médio de cada plano).
  byPlan: {
    plan: AdminPlanId;
    stores: number;
    messages: number;
    transcriptions: number;
    inputTokens: number;
    outputTokens: number;
  }[];
  byStore: {
    storeId: string;
    storeName: string;
    plan: AdminPlanId;
    messages: number;
    transcriptions: number;
    inputTokens: number;
    outputTokens: number;
    quota: number;
    quotaUsedPercent: number;
  }[];
  model: { name: string; reasoningEffort: string };
};

export type AdminPlanLimits = {
  id: AdminPlanId;
  name: string;
  maxProducts: number | null;
  manualProductsEnabled: boolean;
  categoriesEnabled: boolean;
  promotionsEnabled: boolean;
  aiMessagesPerMonth: number;
  aiTranscriptionsPerMonth: number;
};

export type AdminSystem = {
  generatedAt: string;
  runtime: {
    environment: string;
    node: string;
    uptimeSeconds: number;
    memoryMb: number;
    storeBaseDomain: string;
  };
  ai: { model: string; reasoningEffort: string; transcribeModel: string };
  migrations: { applied: number; latest: string | null } | null;
  queue: Record<string, number> | null;
  integrations: { id: string; label: string; ok: boolean; detail: string }[];
};

export type AdminRouteStats = {
  method: string;
  route: string;
  count: number;
  serverErrors: number;
  clientErrors: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  lastAt: number;
};

export type AdminLatency = {
  generatedAt: string;
  windowMinutes: number;
  uptimeSeconds: number;
  requests: number;
  serverErrors: number;
  routes: AdminRouteStats[];
  db: { medianMs: number | null; samplesMs: number[] };
};

export function getAdminSession() {
  return request<{ admin: true }>('/admin/session', { auth: true, renewOn401: true });
}

export function getAdminOverview() {
  return request<AdminOverview>('/admin/overview', { auth: true });
}

export function getAdminStores(params: AdminStoresParams) {
  return request<{ items: AdminStore[]; page: number; pageSize: number; total: number }>(
    `/admin/stores${buildQuery({ ...params })}`,
    { auth: true },
  );
}

export function getAdminAi(period?: string) {
  return request<AdminAi>(`/admin/ai${buildQuery({ period })}`, { auth: true });
}

export function getAdminPlans() {
  return request<{ plans: AdminPlanLimits[] }>('/admin/plans', { auth: true });
}

export function getAdminSystem() {
  return request<AdminSystem>('/admin/system', { auth: true });
}

export function getAdminLatency() {
  return request<AdminLatency>('/admin/latency', { auth: true });
}

export type NewCatalogProduct = {
  name: string;
  brandId: number;
  barCode: string;
  brandSku?: string;
  description?: string;
  basePrice: number;
  productImage?: string;
};

// Foto do produto do catálogo: vai para o S3 (pasta catalog/products) e volta a URL pública.
export function uploadCatalogImage(file: File) {
  return uploadImage('/admin/uploads/catalog-image', file);
}

export function createCatalogProduct(input: NewCatalogProduct) {
  return request<CatalogProduct>('/admin/catalog/products', { method: 'POST', body: input, auth: true });
}

export type UpdateCatalogProduct = Partial<{
  name: string;
  brandId: number;
  barCode: string | null;
  brandSku: string | null;
  description: string | null;
  basePrice: number;
}>;

export function updateCatalogProduct(id: number, input: UpdateCatalogProduct) {
  return request<CatalogProduct>(`/admin/catalog/products/${id}`, { method: 'PATCH', body: input, auth: true });
}

// Sem `force`, produto que alguma loja usa devolve 409 (a mensagem diz em quantas lojas).
export function deleteCatalogProduct(id: number, force = false) {
  return request<null>(`/admin/catalog/products/${id}${force ? '?force=true' : ''}`, { method: 'DELETE', auth: true });
}

// Ativa a conta da cliente sem o código por e-mail.
export function verifyAdminUser(userId: string) {
  return request<null>(`/admin/users/${userId}/verify`, { method: 'POST', auth: true });
}

export type AdminUnverifiedUser = {
  id: string;
  name: string;
  email: string;
  whatsapp: string | null;
  createdAt: string;
};

export function getAdminUnverifiedUsers() {
  return request<{ items: AdminUnverifiedUser[] }>('/admin/users/unverified', { auth: true });
}

// ---------------------------------------------------------------------------
// Gastos com infraestrutura (página Gastos)
// ---------------------------------------------------------------------------

export type CostServiceId = 'neon' | 'fly' | 'upstash' | 's3' | 'openai';
export type CostLimitKey = CostServiceId | 'total';
// ok: dentro do limite. attention: perto. forecast: vai passar até o fim do mês. over: já passou.
// none: sem limite definido ou sem dado.
export type CostLevel = 'none' | 'ok' | 'attention' | 'forecast' | 'over';

export type CostSettings = {
  usdBrl: number;
  // Limite mensal em R$. null = sem limite.
  limits: Record<CostLimitKey, number | null>;
};

export type CostService = {
  id: CostServiceId;
  name: string;
  // billed: o provedor informa o valor cobrado. estimated: calculado a partir do uso.
  kind: 'billed' | 'estimated';
  status: 'ok' | 'not_configured' | 'error';
  error: string | null;
  spentBrl: number | null;
  forecastBrl: number | null;
  limitBrl: number | null;
  level: CostLevel;
  lines: { label: string; brl: number | null }[];
  warnings: string[];
};

export type AdminCosts = {
  generatedAt: string;
  month: string;
  settings: CostSettings;
  services: CostService[];
  total: {
    spentBrl: number;
    forecastBrl: number;
    limitBrl: number | null;
    level: CostLevel;
    missing: string[];
  };
  recipients: string[];
};

// A primeira leitura pode demorar: o servidor pergunta a cada provedor e lista o bucket do S3.
const COSTS_TIMEOUT_MS = 90000;

export function getAdminCosts(refresh = false) {
  return request<AdminCosts>(`/admin/costs${refresh ? '?refresh=true' : ''}`, { auth: true, timeoutMs: COSTS_TIMEOUT_MS });
}

export function updateAdminCostSettings(settings: CostSettings) {
  return request<AdminCosts>('/admin/costs/settings', { method: 'PUT', body: settings, auth: true, timeoutMs: COSTS_TIMEOUT_MS });
}
