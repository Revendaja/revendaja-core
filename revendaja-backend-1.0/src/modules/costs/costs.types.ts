export const SERVICE_IDS = ['neon', 'fly', 'upstash', 's3', 'openai'] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export type LimitKey = ServiceId | 'total';
// Limite mensal em R$. null = sem limite (e sem aviso).
export type Limits = Record<LimitKey, number | null>;

export interface CostSettingsData {
  usdBrl: number;
  limits: Limits;
}

// O mês de cobrança (calendário em UTC, que é como os provedores fecham a fatura).
export interface MonthWindow {
  // "AAAA-MM"
  key: string;
  start: Date;
  end: Date;
  now: Date;
  // Fração do mês que já passou, de 0 a 1.
  elapsed: number;
}

// Uma linha do detalhamento de um serviço. `usd` null = informação sem valor próprio.
export interface CostLine {
  label: string;
  usd: number | null;
}

export interface Measurement {
  spentUsd: number;
  forecastUsd: number;
  lines: CostLine[];
  warnings: string[];
}

export interface CostSource {
  id: ServiceId;
  name: string;
  // `billed`: o provedor informa o valor cobrado. `estimated`: calculamos (uso medido × preço).
  kind: 'billed' | 'estimated';
  isConfigured(): boolean;
  // Por quanto tempo uma leitura vale antes de perguntar de novo ao provedor.
  ttlMs: number;
  measure(month: MonthWindow): Promise<Measurement>;
}

export type ServiceReport =
  | ({ status: 'ok' } & Measurement)
  | { status: 'not_configured' }
  | { status: 'error'; error: string };

// ok: dentro do limite. attention: passou de 80%. forecast: vai passar até o fim do mês.
// over: já passou. none: sem limite definido ou sem dado.
export type Level = 'none' | 'ok' | 'attention' | 'forecast' | 'over';

export interface LineView {
  label: string;
  brl: number | null;
}

export interface ServiceView {
  id: ServiceId;
  name: string;
  kind: 'billed' | 'estimated';
  status: 'ok' | 'not_configured' | 'error';
  error: string | null;
  spentBrl: number | null;
  forecastBrl: number | null;
  limitBrl: number | null;
  level: Level;
  lines: LineView[];
  warnings: string[];
}

export interface CostOverview {
  generatedAt: Date;
  month: string;
  settings: CostSettingsData;
  services: ServiceView[];
  total: {
    spentBrl: number;
    forecastBrl: number;
    limitBrl: number | null;
    level: Level;
    // Serviços que não entraram na soma (não conectados ou com erro).
    missing: string[];
  };
  // Quem recebe os avisos por e-mail (as contas de administradora).
  recipients: string[];
}
