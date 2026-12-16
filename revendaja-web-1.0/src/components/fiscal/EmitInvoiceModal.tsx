'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { requestInvoice } from '@/lib/api/fiscal';
import { getErrorMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import type { FiscalInvoice, FiscalModel, FiscalRecipient } from '@/lib/api/types';
import { MODEL_LABEL, parseRecipient, recipientToForm } from '@/lib/utils/fiscal';
import { Banner, SubmitButton } from '@/components/products/FormParts';
import { Modal } from './Modal';
import { RecipientFields } from './RecipientFields';

const MODEL_HINT: Record<FiscalModel, string> = {
  nfce: 'Cupom para venda ao consumidor. Sai na hora e o CPF é opcional.',
  nfe: 'Nota completa, com DANFE em A4. Exige CPF ou CNPJ e endereço. É a que vale para envio a outro estado.',
};

// Emite (ou tenta de novo) a nota de uma venda. Se a nota não sai, a janela continua aberta com o
// motivo, para corrigir e reenviar.
export function EmitInvoiceModal({
  saleId,
  saleNumber,
  initialModel,
  initialRecipient,
  delivery = false,
  onClose,
}: {
  saleId: string;
  saleNumber: number;
  initialModel: FiscalModel;
  initialRecipient: FiscalRecipient | null;
  delivery?: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [model, setModel] = useState<FiscalModel>(initialModel);
  const [form, setForm] = useState(() => {
    const initial = recipientToForm(initialRecipient);
    return delivery ? { ...initial, withAddress: true } : initial;
  });
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: requestInvoice,
    onSuccess: (invoice: FiscalInvoice) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });
      if (invoice.status === 'action_required' || invoice.status === 'rejected' || invoice.status === 'denied') {
        setError(invoice.message ?? 'A nota não saiu.');
      } else {
        onClose();
      }
    },
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = parseRecipient(form, model);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    mutation.mutate({ saleId, model, recipient: parsed.recipient });
  }

  return (
    <Modal title={`Nota fiscal da venda #${saleNumber}`} busy={mutation.isPending} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {error && (
          <div className="whitespace-pre-line">
            <Banner type="error" message={error} />
          </div>
        )}

        <p className="mb-1.5 text-xs font-semibold text-ink-600">Formato</p>
        <div className="grid grid-cols-2 gap-2">
          {(['nfce', 'nfe'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setModel(option)}
              aria-pressed={model === option}
              disabled={mutation.isPending}
              className={`h-10 rounded-xl text-xs font-semibold transition disabled:opacity-60 ${
                model === option ? 'bg-primary-500 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'
              }`}
            >
              {MODEL_LABEL[option]}
            </button>
          ))}
        </div>
        <p className="mb-4 mt-1.5 text-xs text-ink-400">{MODEL_HINT[model]}</p>

        <RecipientFields model={model} value={form} onChange={setForm} disabled={mutation.isPending} />

        <div className="mt-5">
          <SubmitButton disabled={mutation.isPending}>
            {mutation.isPending ? 'Falando com a SEFAZ...' : `Emitir ${MODEL_LABEL[model]}`}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
