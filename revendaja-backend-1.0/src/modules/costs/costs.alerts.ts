import { env } from '../../config/env';
import { startPeriodicJob } from '../../shared/jobs';
import { logger } from '../../shared/logger';
import type { CostAlertEmailItem } from '../../shared/mail/templates/costAlert';
import { mailService, type MailService } from '../../shared/mail/mailService';
import { monthWindow } from './costs.month';
import { costsRepository, type CostsRepository } from './costs.repository';
import { costsService, type CostsService } from './costs.service';
import type { MonthWindow } from './costs.types';

const DAY_MS = 24 * 60 * 60 * 1000;
// De 6 em 6 horas de propósito: cada rodada consulta o banco, e consultar de pouco em pouco tempo
// não deixaria o Neon dormir (o monitor viraria um gasto).
const INTERVAL_MS = 6 * 60 * 60 * 1000;
// Antes disso a previsão é uma extrapolação de pouquíssimos dias e erra demais para virar e-mail.
const FORECAST_AFTER_DAYS = 3;
const NEAR_AT = 0.8;

type AlertLevel = CostAlertEmailItem['level'];

export function alertFor(
  item: { spentBrl: number; forecastBrl: number; limitBrl: number | null },
  month: MonthWindow,
): AlertLevel | null {
  const { spentBrl, forecastBrl, limitBrl } = item;
  if (limitBrl === null) return null;
  if (spentBrl >= limitBrl) return 'over';
  const days = (month.now.getTime() - month.start.getTime()) / DAY_MS;
  if (days >= FORECAST_AFTER_DAYS && forecastBrl > limitBrl) return 'forecast';
  if (spentBrl >= limitBrl * NEAR_AT) return 'near';
  return null;
}

export class CostAlerter {
  constructor(
    private readonly service: Pick<CostsService, 'overview'> = costsService,
    private readonly repository: Pick<
      CostsRepository,
      'claimAlert' | 'releaseAlerts' | 'adminRecipients'
    > = costsRepository,
    private readonly mail: Pick<MailService, 'sendCostAlert'> = mailService,
    private readonly now: () => Date = () => new Date(),
    private readonly url: string = `${env.WEB_APP_URL.replace(/\/+$/, '')}/admin/gastos`,
  ) {}

  // Confere os gastos e manda, num e-mail só, os avisos que ainda não saíram neste mês. Devolve
  // quantos avisos foram enviados.
  async run(): Promise<number> {
    const month = monthWindow(this.now());
    const overview = await this.service.overview({ refresh: true });

    const candidates = [
      { service: 'total', label: 'Tudo somado', ...overview.total },
      ...overview.services.flatMap((item) =>
        item.status === 'ok' && item.spentBrl !== null && item.forecastBrl !== null
          ? [
              {
                service: item.id as string,
                label: item.name,
                spentBrl: item.spentBrl,
                forecastBrl: item.forecastBrl,
                limitBrl: item.limitBrl,
              },
            ]
          : [],
      ),
    ];

    const claimed: { service: string; level: AlertLevel; item: CostAlertEmailItem }[] = [];
    for (const candidate of candidates) {
      const level = alertFor(candidate, month);
      const { limitBrl } = candidate;
      if (!level || limitBrl === null) continue;
      if (!(await this.repository.claimAlert(month.key, candidate.service, level))) continue;
      claimed.push({
        service: candidate.service,
        level,
        item: {
          label: candidate.label,
          level,
          spentBrl: candidate.spentBrl,
          forecastBrl: candidate.forecastBrl,
          limitBrl,
        },
      });
    }
    if (claimed.length === 0) return 0;

    try {
      const recipients = await this.repository.adminRecipients();
      if (recipients.length === 0) throw new Error('Nenhuma conta admin para receber o aviso.');
      const items = claimed.map((alert) => alert.item);
      for (const recipient of recipients) await this.mail.sendCostAlert(recipient, items, this.url);
    } catch (error) {
      // Não saiu: desfaz a marca para a próxima rodada tentar de novo.
      await this.repository.releaseAlerts(month.key, claimed);
      throw error;
    }
    logger.info({ alerts: claimed.length }, 'Avisos de gasto enviados');
    return claimed.length;
  }
}

// Só em produção: na máquina de quem desenvolve, o e-mail sairia com os números de teste.
export function startCostAlerts(): { stop: () => void } {
  if (env.NODE_ENV !== 'production') return { stop: () => undefined };
  const alerter = new CostAlerter();
  return startPeriodicJob({
    name: 'avisos de gasto',
    intervalMs: INTERVAL_MS,
    run: async () => {
      await alerter.run();
    },
  });
}
