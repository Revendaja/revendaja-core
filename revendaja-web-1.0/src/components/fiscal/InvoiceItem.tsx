'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addInvoiceCorrection,
  cancelInvoice,
  getInvoiceDanfe,
  getInvoiceXml,
  refreshInvoice,
} from '@/lib/api/fiscal';
import { getErrorMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import type { FiscalInvoice, FiscalPrintFormat } from '@/lib/api/types';
import { formatCurrency } from '@/lib/utils/format';
import { formatDateFull } from '@/lib/utils/sales';
import { MODEL_LABEL, STATUS_META, downloadBlob, printHtml, withPrintFormat } from '@/lib/utils/fiscal';
import { Banner, SubmitButton } from '@/components/products/FormParts';
import { EmitInvoiceModal } from './EmitInvoiceModal';
import { Modal } from './Modal';

const ACTION =
  'h-9 rounded-lg border border-ink-200 bg-white px-3 text-xs font-semibold text-ink-700 transition hover:bg-ink-50 disabled:cursor-not-allowed disabled:opacity-60';

type OpenModal = 'cancel' | 'correction' | 'emit' | null;

// Uma nota fiscal com tudo o que dá para fazer com ela. Usada na lista de notas e no detalhe da venda.
export function InvoiceItem({
  invoice,
  printFormat,
  showSale = false,
  canEmit = true,
}: {
  invoice: FiscalInvoice;
  printFormat: FiscalPrintFormat;
  // Mostra "Venda #N" com link (na lista de notas; no detalhe da venda seria repetido).
  showSale?: boolean;
  // false esconde o "Corrigir e emitir" (ex.: a venda já tem outra nota válida).
  canEmit?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<OpenModal>(null);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });

  const refresh = useMutation({
    mutationFn: () => refreshInvoice(invoice.id),
    onSuccess: invalidate,
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  const file = useMutation({
    mutationFn: async (kind: 'danfe' | 'xml') => {
      const name = invoice.accessKey ?? invoice.id;
      if (kind === 'xml') return downloadBlob(await getInvoiceXml(invoice.id), `${name}.xml`);
      const danfe = await getInvoiceDanfe(invoice.id);
      if (danfe.type.includes('pdf')) return downloadBlob(danfe, `danfe-${name}.pdf`);
      printHtml(withPrintFormat(await danfe.text(), printFormat));
    },
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function download(kind: 'danfe' | 'xml') {
    setError(null);
    file.mutate(kind);
  }

  const status = STATUS_META[invoice.status];
  const hasFiles = invoice.status === 'authorized' || invoice.status === 'cancelled';
  const inProgress = invoice.status === 'pending' || invoice.status === 'processing';
  const retryable = invoice.status === 'action_required' || invoice.status === 'rejected';

  return (
    <article className="rounded-2xl border border-ink-100 bg-white p-4" aria-label={`Nota fiscal da venda ${invoice.saleNumber}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-900">
            {MODEL_LABEL[invoice.model]}
            {invoice.number && ` nº ${invoice.number}`}
            {invoice.series && <span className="font-normal text-ink-400"> · série {invoice.series}</span>}
          </p>
          <p className="mt-0.5 text-xs text-ink-500">
            {showSale &&
              (invoice.saleId ? (
                <>
                  <Link href={`/vendas/${invoice.saleId}`} className="font-semibold text-primary-600 hover:underline">
                    Venda #{invoice.saleNumber}
                  </Link>
                  {' · '}
                </>
              ) : (
                <>Venda #{invoice.saleNumber} (excluída) · </>
              ))}
            {formatCurrency(invoice.total)} · {formatDateFull(invoice.authorizedAt ?? invoice.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {invoice.environment === 'homologacao' && (
            <span className="rounded-full bg-ink-800 px-2.5 py-1 text-[11px] font-bold text-white">Teste</span>
          )}
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${status.className}`}>{status.label}</span>
        </div>
      </div>

      {invoice.message && (
        <p
          className={`mt-3 whitespace-pre-line rounded-xl px-3 py-2 text-xs font-medium ${
            inProgress ? 'bg-ink-50 text-ink-600' : retryable && invoice.status === 'action_required' ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger'
          }`}
        >
          {invoice.message}
        </p>
      )}

      {invoice.accessKey && <p className="mt-3 break-all font-mono text-[11px] text-ink-400">Chave: {invoice.accessKey}</p>}
      {invoice.cancelReason && <p className="mt-2 text-xs text-ink-500">Motivo do cancelamento: {invoice.cancelReason}</p>}
      {invoice.corrections.map((correction, index) => (
        <p key={`${correction.createdAt}-${index}`} className="mt-2 text-xs text-ink-500">
          Carta de correção {correction.number ?? index + 1}: {correction.text}
        </p>
      ))}

      {error && (
        <p role="alert" className="mt-3 text-xs font-medium text-danger">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {hasFiles && (
          <>
            <button type="button" className={ACTION} disabled={file.isPending} onClick={() => download('danfe')}>
              {invoice.model === 'nfce' ? 'Imprimir' : 'Baixar DANFE'}
            </button>
            <button type="button" className={ACTION} disabled={file.isPending} onClick={() => download('xml')}>
              Baixar XML
            </button>
          </>
        )}
        {invoice.status === 'authorized' && invoice.model === 'nfe' && (
          <button type="button" className={ACTION} onClick={() => setOpen('correction')}>
            Carta de correção
          </button>
        )}
        {invoice.status === 'authorized' && (
          <button type="button" className={`${ACTION} text-danger hover:bg-danger-soft`} onClick={() => setOpen('cancel')}>
            Cancelar nota
          </button>
        )}
        {inProgress && (
          <button
            type="button"
            className={ACTION}
            disabled={refresh.isPending}
            onClick={() => {
              setError(null);
              refresh.mutate();
            }}
          >
            {refresh.isPending ? 'Consultando...' : 'Atualizar situação'}
          </button>
        )}
        {retryable && canEmit && invoice.saleId && (
          <button type="button" className={ACTION} onClick={() => setOpen('emit')}>
            Corrigir e emitir
          </button>
        )}
      </div>

      {open === 'emit' && invoice.saleId && (
        <EmitInvoiceModal
          saleId={invoice.saleId}
          saleNumber={invoice.saleNumber}
          initialModel={invoice.model}
          initialRecipient={invoice.recipient}
          onClose={close}
        />
      )}
      {open === 'cancel' && (
        <TextActionModal
          title="Cancelar nota fiscal"
          description={
            invoice.model === 'nfce'
              ? 'O cancelamento é enviado à SEFAZ e não pode ser desfeito. Na maioria dos estados a NFC-e só pode ser cancelada até 30 minutos depois de autorizada.'
              : 'O cancelamento é enviado à SEFAZ e não pode ser desfeito. Na maioria dos estados a NF-e pode ser cancelada até 24 horas depois de autorizada.'
          }
          label="Justificativa"
          placeholder="Ex.: cliente desistiu da compra"
          maxLength={255}
          confirmLabel="Cancelar nota"
          run={(text) => cancelInvoice(invoice.id, text)}
          onClose={close}
        />
      )}
      {open === 'correction' && (
        <TextActionModal
          title="Carta de correção"
          description="Serve para corrigir informações da NF-e que não mudam valores, impostos, o cliente nem as datas. A última carta enviada é a que vale."
          label="O que está sendo corrigido"
          placeholder="Ex.: o número correto do endereço de entrega é 1001"
          maxLength={1000}
          confirmLabel="Enviar correção"
          run={(text) => addInvoiceCorrection(invoice.id, text)}
          onClose={close}
        />
      )}
    </article>
  );
}

// A SEFAZ exige pelo menos 15 caracteres na justificativa e na carta de correção.
const MIN_TEXT = 15;

function TextActionModal({
  title,
  description,
  label,
  placeholder,
  maxLength,
  confirmLabel,
  run,
  onClose,
}: {
  title: string;
  description: string;
  label: string;
  placeholder: string;
  maxLength: number;
  confirmLabel: string;
  run: (text: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: run,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });
      onClose();
    },
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (value.length < MIN_TEXT) {
      setError(`Escreva pelo menos ${MIN_TEXT} caracteres (é uma exigência da SEFAZ).`);
      return;
    }
    setError(null);
    mutation.mutate(value);
  }

  return (
    <Modal title={title} busy={mutation.isPending} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="mb-4 text-xs leading-relaxed text-ink-500">{description}</p>
        {error && <Banner type="error" message={error} />}
        <label className="block text-xs font-semibold text-ink-600">
          {label}
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={placeholder}
            maxLength={maxLength}
            rows={3}
            disabled={mutation.isPending}
            className="mt-1.5 w-full rounded-xl border border-ink-200 bg-white p-3 text-sm font-normal text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-primary-500 disabled:opacity-60"
          />
        </label>
        <div className="mt-4">
          <SubmitButton disabled={mutation.isPending}>{mutation.isPending ? 'Enviando à SEFAZ...' : confirmLabel}</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
