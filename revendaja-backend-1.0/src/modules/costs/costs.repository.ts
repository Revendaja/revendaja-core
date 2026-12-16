import { isUniqueViolation } from '../../database/errors';
import { prisma } from '../../database/prisma';
import { SERVICE_IDS, type CostSettingsData, type Limits } from './costs.types';

const ID = 'default';
const DEFAULT_USD_BRL = 5.4;

function emptyLimits(): Limits {
  return { total: null, neon: null, fly: null, upstash: null, s3: null, openai: null };
}

// O JSON do banco pode ser de uma versão antiga (sem um serviço novo): completa com null.
function readLimits(value: unknown): Limits {
  const limits = emptyLimits();
  const stored = (value ?? {}) as Record<string, unknown>;
  for (const key of ['total', ...SERVICE_IDS] as const) {
    const limit = stored[key];
    if (typeof limit === 'number' && limit > 0) limits[key] = limit;
  }
  return limits;
}

export const costsRepository = {
  async getSettings(): Promise<CostSettingsData> {
    const row = await prisma.costSettings.findUnique({ where: { id: ID } });
    if (!row) return { usdBrl: DEFAULT_USD_BRL, limits: emptyLimits() };
    return { usdBrl: row.usdBrl.toNumber(), limits: readLimits(row.limits) };
  },

  async saveSettings(settings: CostSettingsData): Promise<void> {
    const data = { usdBrl: settings.usdBrl, limits: settings.limits };
    await prisma.costSettings.upsert({
      where: { id: ID },
      create: { id: ID, ...data },
      update: data,
    });
  },

  // Marca o aviso como enviado. false = este aviso já saiu neste mês (ou outra instância o pegou).
  async claimAlert(month: string, service: string, level: string): Promise<boolean> {
    try {
      await prisma.costAlert.create({ data: { month, service, level } });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  },

  async releaseAlerts(month: string, alerts: { service: string; level: string }[]): Promise<void> {
    await prisma.costAlert.deleteMany({
      where: { month, OR: alerts.map(({ service, level }) => ({ service, level })) },
    });
  },

  adminRecipients(): Promise<{ name: string; email: string }[]> {
    return prisma.user.findMany({
      where: { role: 'admin' },
      select: { name: true, email: true },
      orderBy: { createdAt: 'asc' },
    });
  },

  // Consumo do assistente no mês, de todas as lojas (inclusive as internas: elas também custam).
  async aiTotals(period: string) {
    const { _sum } = await prisma.aiUsage.aggregate({
      where: { period },
      _sum: { messages: true, transcriptions: true, inputTokens: true, outputTokens: true },
    });
    return {
      messages: _sum.messages ?? 0,
      transcriptions: _sum.transcriptions ?? 0,
      inputTokens: _sum.inputTokens ?? 0,
      outputTokens: _sum.outputTokens ?? 0,
    };
  },
};

export type CostsRepository = typeof costsRepository;
