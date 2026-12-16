'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getFiscalOverview,
  getMonthlyExport,
  invalidateNumbers,
  listInvoices,
  listSalesWithoutInvoice,
  requestInvoicesInBulk,
} from '@/lib/api/fiscal';
import { getErrorMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import type { FiscalEnvironment, FiscalInvoiceStatus, FiscalModel, FiscalSettings } from '@/lib/api/types';
import { formatCurrency } from '@/lib/utils/format';
import { formatDateFull } from '@/lib/utils/sales';
import { MODEL_LABEL, downloadBlob } from '@/lib/utils/fiscal';
import { Icon } from '@/components/dashboard/icons';
import { InvoiceItem } from '@/components/fiscal/InvoiceItem';
import { Modal } from '@/components/fiscal/Modal';
import { Banner, Field, PageHeader, SubmitButton, TextInput } from '@/components/products/FormParts';

const CHIP = 'h-9 rounded-full px-3.5 text-xs font-semibold transition';
const chip = (active: boolean) => `${CHIP} ${active ? 'bg-primary-500 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'}`;
// Enquanto a tela está aberta, a lista se atualiza sozinha: as notas saem por trás.
const POLL_MS = 15000;

const FILTERS: { value: FiscalInvoiceStatus | undefined; label: string }[] = [
  { value: undefined, label: 'Todas' },
  { value: 'authorized', label: 'Autorizadas' },
  { value: 'processing', label: 'Em emissão' },
  { value: 'action_required', label: 'Precisam de atenção' },
  { value: 'rejected', label: 'Recusadas' },
  { value: 'cancelled', label: 'Canceladas' },
];

export default function FiscalPage() {
  const overviewQuery = useQuery({ queryKey: queryKeys.fiscalOverview(), queryFn: getFiscalOverview });
  const overview = overviewQuery.data;

  return (
    <div className="w-full">
      <PageHeader title="Notas fiscais" subtitle="NFC-e e NF-e das suas vendas" backHref="/dashboard" />

      {overviewQuery.isPending && <div className="h-72 animate-pulse rounded-2xl border border-ink-100 bg-ink-50" />}

      {overviewQuery.isError && (
        <div className="rounded-2xl border border-ink-100 p-10 text-center">
          <p className="mb-3 text-sm font-medium text-danger">{getErrorMessage(overviewQuery.error)}</p>
          <button type="button" onClick={() => void overviewQuery.refetch()} className="rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white hover:bg-primary-600">
            Tentar novamente
          </button>
        </div>
      )}

      {overview && !overview.settings && (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-ink-200 bg-white px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-50 text-primary-600">
            <Icon name="file" size={22} />
          </span>
          <p className="mt-4 text-sm font-semibold text-ink-900">Emita nota fiscal das suas vendas</p>
          <p className="mt-1 max-w-sm text-xs text-ink-400">
            Para começar você precisa de CNPJ, inscrição estadual e certificado digital A1. Para NFC-e, também do CSC gerado na SEFAZ do seu estado.
          </p>
          <Link href="/fiscal/configuracao" className="mt-5 rounded-xl bg-primary-500 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-primary-600">
            Configurar
          </Link>
        </div>
      )}

      {overview?.settings && <Invoices settings={overview.settings} canEmit={overview.available && overview.planAllowed} />}
    </div>
  );
}

function Invoices({ settings, canEmit }: { settings: FiscalSettings; canEmit: boolean }) {
  const [tab, setTab] = useState<'invoices' | 'missing'>('invoices');
  const [modal, setModal] = useState<'export' | 'invalidate' | null>(null);
  const close = useCallback(() => setModal(null), []);

  return (
    <div>
      {settings.environment === 'homologacao' && (
        <p className="mb-4 rounded-xl bg-warning-soft px-4 py-3 text-xs font-medium text-warning">
          Você está em modo de teste: as notas emitidas agora não têm valor fiscal. Para valer de verdade, passe para produção em{' '}
          <Link href="/fiscal/configuracao" className="font-semibold underline">
            Configuração fiscal
          </Link>
          .
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'invoices'} onClick={() => setTab('invoices')} className={chip(tab === 'invoices')}>
            Notas
          </button>
          <button type="button" role="tab" aria-selected={tab === 'missing'} onClick={() => setTab('missing')} className={chip(tab === 'missing')}>
            Vendas sem nota
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setModal('export')} className="flex h-9 items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-3 text-xs font-semibold text-ink-700 transition hover:bg-ink-50">
            <Icon name="download" size={14} />
            Exportar para o contador
          </button>
          <button type="button" onClick={() => setModal('invalidate')} className="h-9 rounded-lg border border-ink-200 bg-white px-3 text-xs font-semibold text-ink-700 transition hover:bg-ink-50">
            Inutilizar numeração
          </button>
        </div>
      </div>

      {tab === 'invoices' ? <InvoiceList settings={settings} canEmit={canEmit} /> : <SalesWithoutInvoice canEmit={canEmit} defaultModel={settings.defaultModel} />}

      {modal === 'export' && <ExportModal environment={settings.environment} onClose={close} />}
      {modal === 'invalidate' && <InvalidateModal onClose={close} />}
    </div>
  );
}

function Pagination({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-center gap-3 text-xs text-ink-500">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} className="h-9 rounded-lg border border-ink-200 px-3 font-semibold disabled:opacity-40">
        Anterior
      </button>
      Página {page} de {pages}
      <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)} className="h-9 rounded-lg border border-ink-200 px-3 font-semibold disabled:opacity-40">
        Próxima
      </button>
    </div>
  );
}

function InvoiceList({ settings, canEmit }: { settings: FiscalSettings; canEmit: boolean }) {
  const [status, setStatus] = useState<FiscalInvoiceStatus | undefined>(undefined);
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: queryKeys.fiscalInvoices({ page, status: status ?? null }),
    queryFn: () => listInvoices(page, status),
    placeholderData: keepPreviousData,
    refetchInterval: POLL_MS,
  });

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            type="button"
            aria-pressed={filter.value === status}
            onClick={() => {
              setStatus(filter.value);
              setPage(1);
            }}
            className={`${CHIP} ${filter.value === status ? 'bg-ink-800 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'}`}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {query.isPending && <div className="h-28 animate-pulse rounded-2xl border border-ink-100 bg-ink-50" />}
      {query.isError && <Banner type="error" message={getErrorMessage(query.error)} />}
      {query.data && query.data.items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-ink-200 px-6 py-10 text-center text-xs text-ink-400">
          {status ? 'Nenhuma nota com essa situação.' : 'Nenhuma nota fiscal ainda.'}
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {query.data?.items.map((invoice) => (
          <InvoiceItem key={invoice.id} invoice={invoice} printFormat={settings.printFormat} showSale canEmit={canEmit} />
        ))}
      </div>

      {query.data && <Pagination page={page} total={query.data.total} pageSize={query.data.pageSize} onChange={setPage} />}
    </div>
  );
}

function SalesWithoutInvoice({ canEmit, defaultModel }: { canEmit: boolean; defaultModel: FiscalModel }) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.fiscalSalesWithoutInvoice(page),
    queryFn: () => listSalesWithoutInvoice(page),
    placeholderData: keepPreviousData,
  });
  const items = query.data?.items ?? [];

  const mutation = useMutation({
    mutationFn: requestInvoicesInBulk,
    onSuccess: ({ queued, skipped }) => {
      setSelected(new Set());
      const queuedText = queued === 1 ? '1 nota entrou na fila de emissão.' : `${queued} notas entraram na fila de emissão.`;
      setNotice(skipped > 0 ? `${queuedText} ${skipped} já tinha nota ou não está paga.` : queuedText);
      void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });
    },
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const allSelected = items.length > 0 && items.every((sale) => selected.has(sale.id));

  return (
    <div>
      {error && <Banner type="error" message={error} />}
      {notice && <Banner type="info" message={notice} />}
      {query.isPending && <div className="h-28 animate-pulse rounded-2xl border border-ink-100 bg-ink-50" />}
      {query.isError && <Banner type="error" message={getErrorMessage(query.error)} />}

      {query.data && items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-ink-200 px-6 py-10 text-center text-xs text-ink-400">Todas as vendas pagas têm nota fiscal.</p>
      )}

      {items.length > 0 && (
        <>
          {canEmit && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-ink-600">
                <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((sale) => sale.id)))} className="h-4 w-4 accent-primary-500" />
                Selecionar todas desta página
              </label>
              <button
                type="button"
                disabled={selected.size === 0 || mutation.isPending}
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  mutation.mutate([...selected]);
                }}
                className="h-10 rounded-xl bg-primary-500 px-4 text-xs font-semibold text-white transition hover:bg-primary-600 disabled:opacity-40"
              >
                {mutation.isPending ? 'Enviando...' : `Emitir ${MODEL_LABEL[defaultModel]} das selecionadas (${selected.size})`}
              </button>
            </div>
          )}
          <ul className="flex flex-col gap-2">
            {items.map((sale) => (
              <li key={sale.id} className="flex items-center gap-3 rounded-2xl border border-ink-100 bg-white p-3">
                {canEmit && (
                  <input type="checkbox" checked={selected.has(sale.id)} onChange={() => toggle(sale.id)} aria-label={`Selecionar venda ${sale.number}`} className="h-4 w-4 accent-primary-500" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-900">
                    Venda #{sale.number} · {sale.customerName}
                  </p>
                  <p className="text-xs text-ink-400">{formatDateFull(sale.createdAt)}</p>
                </div>
                <span className="shrink-0 text-sm font-extrabold text-ink-900">{formatCurrency(sale.total)}</span>
                <Link href={`/vendas/${sale.id}`} className="shrink-0 text-xs font-semibold text-primary-600 hover:underline">
                  Abrir
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {query.data && (
        <Pagination
          page={page}
          total={query.data.total}
          pageSize={query.data.pageSize}
          onChange={(next) => {
            setSelected(new Set());
            setPage(next);
          }}
        />
      )}
    </div>
  );
}

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function ExportModal({ environment, onClose }: { environment: FiscalEnvironment; onClose: () => void }) {
  const [month, setMonth] = useState(currentMonth);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => downloadBlob(await getMonthlyExport(month, environment), `notas-${month}.zip`),
    onSuccess: onClose,
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      setError('Escolha o mês.');
      return;
    }
    mutation.mutate();
  }

  return (
    <Modal title="Exportar para o contador" busy={mutation.isPending} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="mb-4 text-xs leading-relaxed text-ink-500">
          Baixa um .zip com os XMLs das notas autorizadas no mês, os cancelamentos e uma planilha de resumo.
          {environment === 'homologacao' && ' Como você está em modo de teste, o pacote traz as notas de teste.'}
        </p>
        {error && <Banner type="error" message={error} />}
        <Field label="Mês">
          <TextInput type="month" value={month} onChange={setMonth} aria-label="Mês" max={currentMonth()} disabled={mutation.isPending} />
        </Field>
        <div className="mt-5">
          <SubmitButton disabled={mutation.isPending}>{mutation.isPending ? 'Preparando...' : 'Baixar pacote'}</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

function InvalidateModal({ onClose }: { onClose: () => void }) {
  const [model, setModel] = useState<FiscalModel>('nfce');
  const [series, setSeries] = useState('1');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: invalidateNumbers,
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const first = Number(from);
    const last = Number(to || from);
    if (!/^\d{1,3}$/.test(series.trim())) return setError('Informe a série (só números).');
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) return setError('Informe o número inicial e o final da faixa.');
    if (reason.trim().length < 15) return setError('Escreva uma justificativa com pelo menos 15 caracteres (é uma exigência da SEFAZ).');
    mutation.mutate({ model, series: series.trim(), from: first, to: last, reason: reason.trim() });
  }

  return (
    <Modal title="Inutilizar numeração" busy={mutation.isPending} onClose={onClose}>
      {mutation.isSuccess ? (
        <div>
          <Banner type="info" message={mutation.data.message ?? 'Numeração inutilizada.'} />
          <button type="button" onClick={onClose} className="h-11 w-full rounded-xl border border-ink-200 text-sm font-semibold text-ink-700 transition hover:bg-ink-50">
            Fechar
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <p className="text-xs leading-relaxed text-ink-500">
            Avisa a SEFAZ que uma faixa de números não será usada (um buraco na sequência). Não serve para cancelar uma nota já emitida e não pode ser desfeito. Na dúvida, fale com o contador.
          </p>
          {error && <Banner type="error" message={error} />}
          <div className="grid grid-cols-2 gap-2">
            {(['nfce', 'nfe'] as const).map((option) => (
              <button key={option} type="button" aria-pressed={option === model} onClick={() => setModel(option)} className={chip(option === model)}>
                {MODEL_LABEL[option]}
              </button>
            ))}
          </div>
          <Field label="Série">
            <TextInput value={series} onChange={setSeries} aria-label="Série" inputMode="numeric" maxLength={3} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Do número">
              <TextInput value={from} onChange={setFrom} aria-label="Do número" inputMode="numeric" maxLength={9} />
            </Field>
            <Field label="Até o número">
              <TextInput value={to} onChange={setTo} aria-label="Até o número" inputMode="numeric" maxLength={9} />
            </Field>
          </div>
          <Field label="Justificativa">
            <TextInput value={reason} onChange={setReason} aria-label="Justificativa" maxLength={255} />
          </Field>
          <div className="mt-2">
            <SubmitButton disabled={mutation.isPending}>{mutation.isPending ? 'Enviando à SEFAZ...' : 'Inutilizar'}</SubmitButton>
          </div>
        </form>
      )}
    </Modal>
  );
}
