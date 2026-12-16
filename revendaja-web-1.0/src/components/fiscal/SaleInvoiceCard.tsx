'use client';

import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getFiscalOverview, listSaleInvoices } from '@/lib/api/fiscal';
import { queryKeys } from '@/lib/api/queryKeys';
import type { SaleDetail } from '@/lib/api/types';
import { isAlive } from '@/lib/utils/fiscal';
import { Icon } from '@/components/dashboard/icons';
import { EmitInvoiceModal } from './EmitInvoiceModal';
import { InvoiceItem } from './InvoiceItem';

// Enquanto a nota está sendo emitida por trás, a tela confere o resultado de tempos em tempos.
const POLL_MS = 5000;

// Bloco "Nota fiscal" do detalhe da venda. Some por inteiro para quem não usa o módulo.
export function SaleInvoiceCard({ sale }: { sale: SaleDetail }) {
  const [emitting, setEmitting] = useState(false);
  const close = useCallback(() => setEmitting(false), []);

  const overviewQuery = useQuery({ queryKey: queryKeys.fiscalOverview(), queryFn: getFiscalOverview });
  const overview = overviewQuery.data;
  const invoicesQuery = useQuery({
    queryKey: queryKeys.fiscalSaleInvoices(sale.id),
    queryFn: () => listSaleInvoices(sale.id),
    enabled: overview?.configured === true,
    refetchInterval: (query) => {
      const latest = query.state.data?.items[0];
      return latest && (latest.status === 'pending' || latest.status === 'processing') ? POLL_MS : false;
    },
  });

  if (!overview?.configured || !overview.settings || !invoicesQuery.data) return null;

  const invoices = invoicesQuery.data.items;
  const hasAlive = invoices.some(isAlive);
  const retryable = invoices.some((invoice) => invoice.status === 'action_required' || invoice.status === 'rejected');
  const canEmit = overview.available && overview.planAllowed && sale.status !== 'cancelled' && !hasAlive;

  if (invoices.length === 0 && !canEmit) return null;

  return (
    <section aria-label="Nota fiscal" className="flex flex-col gap-2.5">
      {invoices.map((invoice) => (
        <InvoiceItem key={invoice.id} invoice={invoice} printFormat={overview.settings!.printFormat} canEmit={canEmit} />
      ))}

      {/* Com uma tentativa que não saiu, o botão de emitir é o "Corrigir e emitir" dela. */}
      {canEmit && !retryable && (
        <button
          type="button"
          onClick={() => setEmitting(true)}
          className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-primary-500 text-sm font-extrabold text-primary-600 transition hover:bg-primary-50"
        >
          <Icon name="file" size={16} />
          Emitir nota fiscal
        </button>
      )}

      {emitting && (
        <EmitInvoiceModal
          saleId={sale.id}
          saleNumber={sale.number}
          initialModel={overview.settings.defaultModel}
          initialRecipient={null}
          delivery={sale.fulfillment === 'delivery'}
          onClose={close}
        />
      )}
    </section>
  );
}
