import { logger } from '../../shared/logger';
import { monthWindow } from './costs.month';
import { costsRepository, type CostsRepository } from './costs.repository';
import { SourceError, defaultSources } from './costs.sources';
import type {
  CostOverview,
  CostSettingsData,
  CostSource,
  Level,
  MonthWindow,
  ServiceReport,
  ServiceView,
} from './costs.types';

const cents = (value: number) => Math.round(value * 100) / 100;

const ATTENTION_AT = 0.8;

export function levelFor(spentBrl: number, forecastBrl: number, limitBrl: number | null): Level {
  if (limitBrl === null) return 'none';
  if (spentBrl >= limitBrl) return 'over';
  if (forecastBrl > limitBrl) return 'forecast';
  if (forecastBrl >= limitBrl * ATTENTION_AT) return 'attention';
  return 'ok';
}

interface Cached {
  at: number;
  month: string;
  report: ServiceReport;
}

export class CostsService {
  private readonly cache = new Map<string, Cached>();

  constructor(
    private readonly sources: CostSource[] = defaultSources(),
    private readonly repository: CostsRepository = costsRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(options: { refresh?: boolean } = {}): Promise<CostOverview> {
    const month = monthWindow(this.now());
    const [settings, recipients, reports] = await Promise.all([
      this.repository.getSettings(),
      this.repository.adminRecipients(),
      Promise.all(this.sources.map((source) => this.read(source, month, options.refresh ?? false))),
    ]);
    const brl = (usd: number) => cents(usd * settings.usdBrl);

    const services: ServiceView[] = this.sources.map((source, index) => {
      const report = reports[index]!;
      const limitBrl = settings.limits[source.id];
      const base = { id: source.id, name: source.name, kind: source.kind, limitBrl };
      if (report.status !== 'ok') {
        return {
          ...base,
          status: report.status,
          error: report.status === 'error' ? report.error : null,
          spentBrl: null,
          forecastBrl: null,
          level: 'none',
          lines: [],
          warnings: [],
        };
      }
      const spentBrl = brl(report.spentUsd);
      const forecastBrl = brl(report.forecastUsd);
      return {
        ...base,
        status: 'ok',
        error: null,
        spentBrl,
        forecastBrl,
        level: levelFor(spentBrl, forecastBrl, limitBrl),
        lines: report.lines.map((line) => ({
          label: line.label,
          brl: line.usd === null ? null : brl(line.usd),
        })),
        warnings: report.warnings,
      };
    });

    const spentBrl = cents(services.reduce((sum, item) => sum + (item.spentBrl ?? 0), 0));
    const forecastBrl = cents(services.reduce((sum, item) => sum + (item.forecastBrl ?? 0), 0));
    return {
      generatedAt: month.now,
      month: month.key,
      settings,
      services,
      total: {
        spentBrl,
        forecastBrl,
        limitBrl: settings.limits.total,
        level: levelFor(spentBrl, forecastBrl, settings.limits.total),
        missing: services.filter((item) => item.status !== 'ok').map((item) => item.name),
      },
      recipients: recipients.map((recipient) => recipient.email),
    };
  }

  async updateSettings(settings: CostSettingsData): Promise<CostOverview> {
    await this.repository.saveSettings(settings);
    return this.overview();
  }

  // Lê um provedor, com cache. A falha de um não derruba a página nem os outros.
  private async read(
    source: CostSource,
    month: MonthWindow,
    refresh: boolean,
  ): Promise<ServiceReport> {
    if (!source.isConfigured()) return { status: 'not_configured' };

    const cached = this.cache.get(source.id);
    const fresh =
      cached && cached.month === month.key && month.now.getTime() - cached.at < source.ttlMs;
    if (fresh && !refresh) return cached.report;

    try {
      const report: ServiceReport = { status: 'ok', ...(await source.measure(month)) };
      this.cache.set(source.id, { at: month.now.getTime(), month: month.key, report });
      return report;
    } catch (error) {
      logger.warn({ err: error, service: source.id }, 'Monitor de gastos: leitura falhou');
      return {
        status: 'error',
        error: error instanceof SourceError ? error.message : 'Não deu para ler agora.',
      };
    }
  }
}

export const costsService = new CostsService();
