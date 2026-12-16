import { logger } from '../../shared/logger';
import { FISCAL_PLANS } from '../store/store.plans';
import type { Store } from '../store/store.types';
import { fiscalEmitter, type FiscalEmitter } from './fiscal.emitter';
import { isFiscalConfigured } from './fiscal.provider';
import { fiscalRepository, type FiscalRepository } from './fiscal.repository';
import type { SaleInvoiceChoice } from './fiscal.schema';

// Venda registrada com data antiga (lançando o mês passado, por exemplo) não emite nota sozinha.
const AUTO_EMIT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PaidSale {
  id: string;
  number: number;
  total: number;
  source: 'manual' | 'online';
  createdAt: Date;
}

// O que o módulo de vendas precisa saber do fiscal: "esta venda ficou paga".
export interface FiscalSaleHooks {
  // Coloca a nota da venda na fila, se for o caso. Nunca lança: falha na nota não desfaz a venda.
  onSalePaid(
    store: Pick<Store, 'id' | 'plan'>,
    sale: PaidSale,
    choice: SaleInvoiceChoice | null,
  ): Promise<void>;
}

interface Dependencies {
  repository: Pick<FiscalRepository, 'getSettings' | 'saleHasInvoices' | 'requestInvoice'>;
  emitter: Pick<FiscalEmitter, 'process'>;
  isAvailable: () => boolean;
  now: () => Date;
}

export function createFiscalSaleHooks({
  repository = fiscalRepository,
  emitter = fiscalEmitter,
  isAvailable = isFiscalConfigured,
  now = () => new Date(),
}: Partial<Dependencies> = {}): FiscalSaleHooks {
  return {
    async onSalePaid(store, sale, choice) {
      if (!isAvailable() || choice?.model === 'none' || !FISCAL_PLANS.includes(store.plan)) return;

      try {
        const settings = await repository.getSettings(store.id);
        if (!settings || settings.providerCompanyId === null) return;
        if (!choice) {
          if (!settings.autoEmit) return;
          const age = now().getTime() - sale.createdAt.getTime();
          if (sale.source === 'manual' && age > AUTO_EMIT_MAX_AGE_MS) return;
        }
        // A venda já teve nota (mesmo recusada ou cancelada): quem decide o próximo passo é a loja.
        if (await repository.saleHasInvoices(store.id, sale.id)) return;

        const result = await repository.requestInvoice({
          storeId: store.id,
          saleId: sale.id,
          saleNumber: sale.number,
          total: sale.total,
          cnpj: settings.cnpj,
          model: choice?.model ?? settings.defaultModel,
          environment: settings.environment,
          recipient: choice?.recipient ?? null,
          automatic: true,
        });
        // Sem esperar: a venda responde na hora e a nota segue por trás. Se o processo cair aqui,
        // a rotina periódica pega a nota da fila.
        if (result.kind === 'queued') void emitter.process(result.invoice.id);
      } catch (error) {
        logger.error({ err: error, saleId: sale.id }, 'Falha ao colocar a nota fiscal na fila');
      }
    },
  };
}

export const fiscalSaleHooks = createFiscalSaleHooks();
