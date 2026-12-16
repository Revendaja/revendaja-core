import type { StorePlan } from './store.types';

// Nome exibido de cada plano (badge da Home, tela Mais e mensagens de limite atingido).
export const STORE_PLAN_NAMES: Record<StorePlan, string> = {
  free: 'Gratuito',
  starter: 'Inicial',
  premium: 'Pro',
};

// Planos que podem emitir nota fiscal (cada empresa e cada nota têm custo no emissor). Ver, baixar e
// cancelar notas já emitidas continua liberado em qualquer plano.
export const FISCAL_PLANS: readonly StorePlan[] = ['premium'];

// Limites e recursos liberados por plano (ver docs/CUSTOS_E_PLANOS.md para a proposta completa).
// `maxProducts: null` = sem limite de produtos.
export interface StorePlanLimits {
  maxProducts: number | null;
  manualProductsEnabled: boolean;
  categoriesEnabled: boolean;
  promotionsEnabled: boolean;
  // Relatório de mais vendidos (Inicial em diante).
  topProductsReportEnabled: boolean;
  // Relatórios avançados: produtos parados e marcas mais vendidas (só Pro).
  advancedReportsEnabled: boolean;
}

export const STORE_PLAN_LIMITS: Record<StorePlan, StorePlanLimits> = {
  free: {
    maxProducts: 30,
    manualProductsEnabled: false,
    categoriesEnabled: false,
    promotionsEnabled: false,
    topProductsReportEnabled: false,
    advancedReportsEnabled: false,
  },
  starter: {
    maxProducts: 200,
    manualProductsEnabled: true,
    categoriesEnabled: true,
    promotionsEnabled: true,
    topProductsReportEnabled: true,
    advancedReportsEnabled: false,
  },
  premium: {
    maxProducts: null,
    manualProductsEnabled: true,
    categoriesEnabled: true,
    promotionsEnabled: true,
    topProductsReportEnabled: true,
    advancedReportsEnabled: true,
  },
};
