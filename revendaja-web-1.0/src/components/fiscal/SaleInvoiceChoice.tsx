'use client';

import { useQuery } from '@tanstack/react-query';
import { getFiscalOverview } from '@/lib/api/fiscal';
import { queryKeys } from '@/lib/api/queryKeys';
import type { FiscalModel } from '@/lib/api/types';
import { MODEL_LABEL, recipientToForm, type RecipientForm } from '@/lib/utils/fiscal';
import { RecipientFields } from './RecipientFields';

export type InvoiceChoiceState = { model: 'none' | FiscalModel; form: RecipientForm };

const OPTIONS = [
  { model: 'none', label: 'Sem nota' },
  { model: 'nfce', label: MODEL_LABEL.nfce },
  { model: 'nfe', label: MODEL_LABEL.nfe },
] as const;

// Escolha do formato da nota na tela de nova venda. `value` null = a pessoa não mexeu, e aí vale a
// configuração da loja. Some para quem não tem o módulo configurado.
export function SaleInvoiceChoice({
  value,
  onChange,
  disabled,
}: {
  value: InvoiceChoiceState | null;
  onChange: (value: InvoiceChoiceState) => void;
  disabled?: boolean;
}) {
  const overviewQuery = useQuery({ queryKey: queryKeys.fiscalOverview(), queryFn: getFiscalOverview });
  const overview = overviewQuery.data;
  if (!overview?.available || !overview.planAllowed || !overview.configured || !overview.settings) return null;

  const { settings } = overview;
  const state: InvoiceChoiceState = value ?? {
    model: settings.autoEmit ? settings.defaultModel : 'none',
    form: recipientToForm(null),
  };

  return (
    <section className="rounded-2xl border border-ink-100 bg-white p-5">
      <h2 className="text-sm font-semibold text-ink-900">Nota fiscal</h2>
      {settings.environment === 'homologacao' && (
        <p className="mt-1 text-xs text-ink-400">Você está em modo de teste: as notas não têm valor fiscal.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {OPTIONS.map(({ model, label }) => (
          <button
            key={model}
            type="button"
            onClick={() => onChange({ ...state, model })}
            aria-pressed={state.model === model}
            disabled={disabled}
            className={`h-10 rounded-full px-4 text-xs font-semibold transition disabled:opacity-60 ${
              state.model === model ? 'bg-primary-500 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {state.model !== 'none' && (
        <div className="mt-4">
          <RecipientFields model={state.model} value={state.form} onChange={(form) => onChange({ ...state, form })} disabled={disabled} />
        </div>
      )}
    </section>
  );
}
