'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createTaxProfile,
  deleteTaxProfile,
  getFiscalOverview,
  listFiscalProducts,
  listTaxProfiles,
  updateFiscalProducts,
  updateTaxProfile,
} from '@/lib/api/fiscal';
import { getErrorMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import type { FiscalProduct, FiscalRegime, TaxProfile, TaxProfileInput } from '@/lib/api/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Modal } from '@/components/fiscal/Modal';
import { Icon } from '@/components/dashboard/icons';
import { Banner, Field, PageHeader, SubmitButton, TextInput, ToggleRow } from '@/components/products/FormParts';

const CARD = 'rounded-2xl border border-ink-100 bg-white p-5';
const SELECT =
  'h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm text-ink-900 outline-none transition focus:border-primary-500 disabled:opacity-60';

type Option = { value: string; label: string };

const CSOSN_OPTIONS: Option[] = [
  { value: '102', label: '102 — Sem permissão de crédito' },
  { value: '103', label: '103 — Isenção para faixa de receita' },
  { value: '300', label: '300 — Imune' },
  { value: '400', label: '400 — Não tributada' },
  { value: '500', label: '500 — ICMS já recolhido por substituição tributária' },
];

const ICMS_CST_OPTIONS: Option[] = [
  { value: '00', label: '00 — Tributada integralmente' },
  { value: '40', label: '40 — Isenta' },
  { value: '41', label: '41 — Não tributada' },
  { value: '60', label: '60 — ICMS já recolhido por substituição tributária' },
];

const PIS_COFINS_OPTIONS: Option[] = [
  { value: '01', label: '01 — Tributável, alíquota básica' },
  { value: '02', label: '02 — Tributável, alíquota diferenciada' },
  { value: '04', label: '04 — Monofásica, revenda a alíquota zero' },
  { value: '05', label: '05 — Substituição tributária' },
  { value: '06', label: '06 — Alíquota zero' },
  { value: '07', label: '07 — Isenta' },
  { value: '08', label: '08 — Sem incidência' },
  { value: '09', label: '09 — Suspensão' },
  { value: '49', label: '49 — Outras operações de saída' },
  { value: '99', label: '99 — Outras operações' },
];

const ORIGIN_OPTIONS: Option[] = [
  { value: '0', label: '0 — Nacional' },
  { value: '1', label: '1 — Estrangeira, importação direta' },
  { value: '2', label: '2 — Estrangeira, comprada no mercado interno' },
  { value: '3', label: '3 — Nacional, conteúdo importado de 40% a 70%' },
  { value: '4', label: '4 — Nacional, processo produtivo básico' },
  { value: '5', label: '5 — Nacional, conteúdo importado até 40%' },
  { value: '6', label: '6 — Estrangeira, importação direta, sem similar nacional' },
  { value: '7', label: '7 — Estrangeira, mercado interno, sem similar nacional' },
  { value: '8', label: '8 — Nacional, conteúdo importado acima de 70%' },
];

function usesCsosn(regime: FiscalRegime): boolean {
  return regime === 'simples_nacional' || regime === 'mei';
}

// Pontos de partida para quem revende cosméticos. Preenchem o formulário; quem confirma é o contador.
function presetsFor(regime: FiscalRegime): { label: string; values: Partial<FormState> }[] {
  return usesCsosn(regime)
    ? [
        { label: 'Revenda comum', values: { cfop: '5102', cfopInterstate: '6108', icmsCode: '102', pisCode: '49', cofinsCode: '49' } },
        { label: 'Revenda com substituição tributária', values: { cfop: '5405', cfopInterstate: '6404', icmsCode: '500', pisCode: '49', cofinsCode: '49' } },
      ]
    : [
        { label: 'Revenda tributada', values: { cfop: '5102', cfopInterstate: '6108', icmsCode: '00', pisCode: '04', cofinsCode: '04' } },
        { label: 'Revenda com substituição tributária', values: { cfop: '5405', cfopInterstate: '6404', icmsCode: '60', pisCode: '04', cofinsCode: '04' } },
      ];
}

export default function TaxesPage() {
  const overviewQuery = useQuery({ queryKey: queryKeys.fiscalOverview(), queryFn: getFiscalOverview });
  const overview = overviewQuery.data;

  return (
    <div className="w-full">
      <PageHeader title="Tributos" subtitle="Os códigos fiscais que vão na nota de cada produto" backHref="/fiscal" />

      {overviewQuery.isPending && <div className="h-72 animate-pulse rounded-2xl border border-ink-100 bg-ink-50" />}
      {overviewQuery.isError && <Banner type="error" message={getErrorMessage(overviewQuery.error)} />}

      {overview && !overview.settings && (
        <div className={`${CARD} flex flex-col items-start gap-3`}>
          <p className="text-sm text-ink-600">Primeiro cadastre a sua empresa: os códigos de imposto dependem do regime tributário dela.</p>
          <Link href="/fiscal/configuracao" className="rounded-xl bg-primary-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-primary-600">
            Ir para a configuração fiscal
          </Link>
        </div>
      )}

      {overview?.settings && <TaxesContent regime={overview.settings.regime} />}
    </div>
  );
}

function TaxesContent({ regime }: { regime: FiscalRegime }) {
  const queryClient = useQueryClient();
  // 'new' = criando; um grupo = editando; null = janela fechada.
  const [editing, setEditing] = useState<TaxProfile | 'new' | null>(null);
  const [deleting, setDeleting] = useState<TaxProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeEditor = useCallback(() => setEditing(null), []);
  const closeDelete = useCallback(() => setDeleting(null), []);

  const profilesQuery = useQuery({ queryKey: queryKeys.fiscalProfiles(), queryFn: listTaxProfiles });
  const profiles = profilesQuery.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteTaxProfile(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() }),
    onError: (cause) => setError(getErrorMessage(cause)),
    onSettled: () => setDeleting(null),
  });

  return (
    <div className="flex flex-col gap-6">
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink-900">Grupos tributários</h2>
            <p className="text-xs text-ink-400">Todo produto usa o grupo padrão, a não ser que você escolha outro para ele.</p>
          </div>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary-500 px-4 text-xs font-semibold text-white transition hover:bg-primary-600"
          >
            <Icon name="plus" size={16} />
            Novo grupo
          </button>
        </div>

        {error && <Banner type="error" message={error} />}
        {profilesQuery.isError && <Banner type="error" message={getErrorMessage(profilesQuery.error)} />}
        {profilesQuery.isSuccess && profiles.length === 0 && (
          <div className="rounded-2xl border border-dashed border-ink-200 px-6 py-10 text-center text-xs text-ink-400">
            Nenhum grupo ainda. Crie o primeiro para conseguir emitir notas.
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          {profiles.map((profile) => (
            <article key={profile.id} className="rounded-2xl border border-ink-100 bg-white p-4" aria-label={`Grupo ${profile.name}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-semibold text-ink-900">{profile.name}</p>
                {profile.isDefault && <span className="shrink-0 rounded-full bg-primary-50 px-2.5 py-1 text-[11px] font-bold text-primary-700">Padrão</span>}
              </div>
              <p className="mt-2 text-xs text-ink-500">
                CFOP {profile.cfop} · ICMS {profile.icmsCode} · PIS {profile.pisCode} · COFINS {profile.cofinsCode}
              </p>
              <p className="mt-0.5 text-xs text-ink-500">{profile.ncm ? `NCM ${profile.ncm}` : 'Sem NCM: cada produto precisa informar o seu'}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => setEditing(profile)} className="h-9 rounded-lg border border-ink-200 px-3 text-xs font-semibold text-ink-700 transition hover:bg-ink-50">
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setDeleting(profile);
                  }}
                  className="h-9 rounded-lg px-3 text-xs font-semibold text-danger transition hover:bg-danger-soft"
                >
                  Apagar
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <ProductsSection profiles={profiles} />

      {editing !== null && <ProfileModal regime={regime} profile={editing === 'new' ? null : editing} onClose={closeEditor} />}
      {deleting && (
        <ConfirmDialog
          title={`Apagar o grupo "${deleting.name}"?`}
          confirmLabel="Apagar"
          tone="danger"
          busy={deleteMutation.isPending}
          onCancel={closeDelete}
          onConfirm={() => deleteMutation.mutate(deleting.id)}
        >
          <p>Os produtos que usam este grupo passam a usar o grupo padrão. As notas já emitidas não mudam.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

type FormState = {
  name: string;
  isDefault: boolean;
  ncm: string;
  cest: string;
  origin: string;
  cfop: string;
  cfopInterstate: string;
  icmsCode: string;
  icmsRate: string;
  pisCode: string;
  pisRate: string;
  cofinsCode: string;
  cofinsRate: string;
  ibsCbsCode: string;
  ibsCbsClass: string;
  unit: string;
};

function toForm(profile: TaxProfile | null): FormState {
  const rate = (value: number) => (value ? String(value).replace('.', ',') : '');
  return {
    name: profile?.name ?? '',
    isDefault: profile?.isDefault ?? false,
    ncm: profile?.ncm ?? '',
    cest: profile?.cest ?? '',
    origin: String(profile?.origin ?? 0),
    cfop: profile?.cfop ?? '',
    cfopInterstate: profile?.cfopInterstate ?? '',
    icmsCode: profile?.icmsCode ?? '',
    icmsRate: rate(profile?.icmsRate ?? 0),
    pisCode: profile?.pisCode ?? '',
    pisRate: rate(profile?.pisRate ?? 0),
    cofinsCode: profile?.cofinsCode ?? '',
    cofinsRate: rate(profile?.cofinsRate ?? 0),
    ibsCbsCode: profile?.ibsCbsCode ?? '000',
    ibsCbsClass: profile?.ibsCbsClass ?? '000001',
    unit: profile?.unit ?? 'UN',
  };
}

const hasRate = (code: string) => code === '01' || code === '02';

function parseProfile(form: FormState): { ok: true; input: TaxProfileInput } | { ok: false; error: string } {
  const digits = (value: string) => value.replace(/\D/g, '');
  const rate = (value: string) => Number(value.trim().replace(',', '.') || '0');

  if (!form.name.trim()) return { ok: false, error: 'Dê um nome para o grupo. Ex.: Perfumaria.' };
  const ncm = digits(form.ncm);
  if (ncm && ncm.length !== 8) return { ok: false, error: 'O NCM tem 8 números.' };
  const cest = digits(form.cest);
  if (cest && cest.length !== 7) return { ok: false, error: 'O CEST tem 7 números.' };
  if (!/^5\d{3}$/.test(form.cfop)) return { ok: false, error: 'O CFOP de venda no estado tem 4 números e começa com 5.' };
  if (!/^6\d{3}$/.test(form.cfopInterstate)) return { ok: false, error: 'O CFOP de venda para outro estado tem 4 números e começa com 6.' };
  if (!form.icmsCode || !form.pisCode || !form.cofinsCode) return { ok: false, error: 'Escolha os códigos de ICMS, PIS e COFINS.' };

  const rates = {
    icmsRate: form.icmsCode === '00' ? rate(form.icmsRate) : 0,
    pisRate: hasRate(form.pisCode) ? rate(form.pisRate) : 0,
    cofinsRate: hasRate(form.cofinsCode) ? rate(form.cofinsRate) : 0,
  };
  if (Object.values(rates).some((value) => !(value >= 0 && value <= 100))) return { ok: false, error: 'As alíquotas vão de 0 a 100. Ex.: 18 ou 0,65.' };
  if (form.icmsCode === '00' && rates.icmsRate === 0) return { ok: false, error: 'Informe a alíquota de ICMS do seu estado.' };

  if (!/^\d{3}$/.test(form.ibsCbsCode) || !/^\d{6}$/.test(form.ibsCbsClass)) return { ok: false, error: 'O CST do IBS/CBS tem 3 números e a classificação tributária tem 6.' };

  return {
    ok: true,
    input: {
      name: form.name.trim(),
      isDefault: form.isDefault,
      ncm: ncm || null,
      cest: cest || null,
      origin: Number(form.origin),
      cfop: form.cfop,
      cfopInterstate: form.cfopInterstate,
      icmsCode: form.icmsCode,
      pisCode: form.pisCode,
      cofinsCode: form.cofinsCode,
      ...rates,
      ibsCbsCode: form.ibsCbsCode,
      ibsCbsClass: form.ibsCbsClass,
      unit: form.unit.trim() || 'UN',
    },
  };
}

function ProfileModal({ regime, profile, onClose }: { regime: FiscalRegime; profile: TaxProfile | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => toForm(profile));
  const [error, setError] = useState<string | null>(null);
  const set = (changes: Partial<FormState>) => setForm((current) => ({ ...current, ...changes }));

  const mutation = useMutation({
    mutationFn: (input: TaxProfileInput) => (profile ? updateTaxProfile(profile.id, input) : createTaxProfile(input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });
      onClose();
    },
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = parseProfile(form);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    mutation.mutate(parsed.input);
  }

  const disabled = mutation.isPending;
  const select = (key: keyof FormState, label: string, options: Option[], placeholder = 'Selecione') => (
    <Field label={label}>
      <select value={String(form[key])} onChange={(event) => set({ [key]: event.target.value })} aria-label={label} disabled={disabled} className={SELECT}>
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
  const text = (key: keyof FormState, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field label={label} hint={hint}>
      <TextInput {...props} value={String(form[key])} onChange={(value) => set({ [key]: value })} aria-label={label} disabled={disabled} />
    </Field>
  );

  return (
    <Modal title={profile ? 'Editar grupo tributário' : 'Novo grupo tributário'} busy={disabled} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {error && <Banner type="error" message={error} />}

        {!profile && (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-ink-600">Começar por um modelo</p>
            <div className="flex flex-wrap gap-2">
              {presetsFor(regime).map((preset) => (
                <button key={preset.label} type="button" onClick={() => set(preset.values)} disabled={disabled} className="h-9 rounded-full bg-ink-50 px-3.5 text-xs font-semibold text-ink-600 transition hover:bg-ink-100">
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-ink-400">Os modelos só preenchem os campos. Confirme os códigos com o seu contador antes de emitir em produção.</p>
          </div>
        )}

        {text('name', 'Nome do grupo', { placeholder: 'Ex.: Perfumaria', maxLength: 60 })}
        <div className="grid grid-cols-2 gap-3">
          {text('ncm', 'NCM (opcional)', { placeholder: '33030010', maxLength: 10 })}
          {text('cest', 'CEST (se tiver ST)', { placeholder: '2000700', maxLength: 9 })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {text('cfop', 'CFOP no estado', { placeholder: '5102', inputMode: 'numeric', maxLength: 4 })}
          {text('cfopInterstate', 'CFOP para outro estado', { placeholder: '6108', inputMode: 'numeric', maxLength: 4 })}
        </div>
        {select('icmsCode', usesCsosn(regime) ? 'ICMS (CSOSN)' : 'ICMS (CST)', usesCsosn(regime) ? CSOSN_OPTIONS : ICMS_CST_OPTIONS)}
        {form.icmsCode === '00' && text('icmsRate', 'Alíquota de ICMS (%)', { placeholder: '18', inputMode: 'decimal' })}
        {select('pisCode', 'PIS', PIS_COFINS_OPTIONS)}
        {hasRate(form.pisCode) && text('pisRate', 'Alíquota de PIS (%)', { placeholder: '0,65', inputMode: 'decimal' })}
        {select('cofinsCode', 'COFINS', PIS_COFINS_OPTIONS)}
        {hasRate(form.cofinsCode) && text('cofinsRate', 'Alíquota de COFINS (%)', { placeholder: '3', inputMode: 'decimal' })}

        <details className="rounded-xl bg-ink-50 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-ink-700">Origem, unidade e IBS/CBS</summary>
          <div className="mt-3 flex flex-col gap-3">
            {select('origin', 'Origem da mercadoria', ORIGIN_OPTIONS)}
            {text('unit', 'Unidade', { placeholder: 'UN', maxLength: 6 })}
            <div className="grid grid-cols-2 gap-3">
              {text('ibsCbsCode', 'CST do IBS/CBS', { inputMode: 'numeric', maxLength: 3 })}
              {text('ibsCbsClass', 'Classificação (cClassTrib)', { inputMode: 'numeric', maxLength: 6 })}
            </div>
          </div>
        </details>

        <ToggleRow title="Usar como grupo padrão" description="Vale para todo produto que não tem um grupo escolhido." checked={form.isDefault} onChange={(isDefault) => set({ isDefault })} disabled={disabled} />

        <div className="mt-2">
          <SubmitButton loading={disabled}>{profile ? 'Salvar grupo' : 'Criar grupo'}</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

function ProductsSection({ profiles }: { profiles: TaxProfile[] }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search.trim(), 350);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const productsQuery = useQuery({
    queryKey: queryKeys.fiscalProducts({ page, term }),
    queryFn: () => listFiscalProducts(page, term),
    placeholderData: keepPreviousData,
  });
  const data = productsQuery.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const mutation = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: Parameters<typeof updateFiscalProducts>[1] }) => updateFiscalProducts([id], changes),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() }),
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function update(id: string, changes: Parameters<typeof updateFiscalProducts>[1]) {
    setError(null);
    mutation.mutate({ id, changes });
  }

  return (
    <section>
      <h2 className="text-sm font-semibold text-ink-900">Produtos</h2>
      <p className="mb-3 text-xs text-ink-400">Informe o NCM do produto quando ele for diferente do NCM do grupo. O NCM costuma vir na nota de compra da marca.</p>

      <label className="mb-3 flex h-11 items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 transition focus-within:border-primary-500">
        <Icon name="search" size={16} className="text-ink-400" />
        <input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Buscar produto"
          aria-label="Buscar produto"
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink-900 outline-none placeholder:text-ink-400"
        />
      </label>

      {error && <Banner type="error" message={error} />}
      {productsQuery.isError && <Banner type="error" message={getErrorMessage(productsQuery.error)} />}
      {data && data.items.length === 0 && <p className="py-8 text-center text-xs text-ink-400">Nenhum produto encontrado.</p>}

      <ul className="flex flex-col gap-2.5">
        {data?.items.map((product) => (
          // O NCM entra na chave: quando o valor salvo muda, o campo da linha recomeça a partir dele.
          <ProductRow key={`${product.id}:${product.ncm ?? ''}:${product.cest ?? ''}`} product={product} profiles={profiles} busy={mutation.isPending} onChange={(changes) => update(product.id, changes)} onError={setError} />
        ))}
      </ul>

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-xs text-ink-500">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="h-9 rounded-lg border border-ink-200 px-3 font-semibold disabled:opacity-40">
            Anterior
          </button>
          Página {page} de {pages}
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="h-9 rounded-lg border border-ink-200 px-3 font-semibold disabled:opacity-40">
            Próxima
          </button>
        </div>
      )}
    </section>
  );
}

function ProductRow({
  product,
  profiles,
  busy,
  onChange,
  onError,
}: {
  product: FiscalProduct;
  profiles: TaxProfile[];
  busy: boolean;
  onChange: (changes: { ncm?: string | null; cest?: string | null; profileId?: string | null }) => void;
  onError: (message: string) => void;
}) {
  const [ncm, setNcm] = useState(product.ncm ?? '');
  const [cest, setCest] = useState(product.cest ?? '');
  const dirty = ncm !== (product.ncm ?? '') || cest !== (product.cest ?? '');

  function save(event: React.FormEvent) {
    event.preventDefault();
    const cleanNcm = ncm.replace(/\D/g, '');
    const cleanCest = cest.replace(/\D/g, '');
    if (cleanNcm && cleanNcm.length !== 8) return onError(`O NCM de "${product.name}" precisa ter 8 números.`);
    if (cleanCest && cleanCest.length !== 7) return onError(`O CEST de "${product.name}" precisa ter 7 números.`);
    onChange({ ncm: cleanNcm || null, cest: cleanCest || null });
  }

  const field = 'h-10 w-full rounded-xl border border-ink-200 bg-white px-3 text-xs text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-primary-500 disabled:opacity-60';

  return (
    <li className="rounded-2xl border border-ink-100 bg-white p-3">
      <form onSubmit={save} noValidate className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_11rem_8rem_7rem_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink-50">
            {product.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={product.image} alt="" className="h-full w-full object-cover" />
            ) : (
              <Icon name="box" size={17} className="text-primary-500" />
            )}
          </span>
          <span className="min-w-0 truncate text-sm font-semibold text-ink-900">{product.name}</span>
        </div>
        <select
          value={product.profileId ?? ''}
          onChange={(event) => onChange({ profileId: event.target.value || null })}
          aria-label={`Grupo tributário de ${product.name}`}
          disabled={busy}
          className={field}
        >
          <option value="">Grupo padrão</option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
        <input value={ncm} onChange={(event) => setNcm(event.target.value)} placeholder="NCM do grupo" aria-label={`NCM de ${product.name}`} maxLength={10} disabled={busy} className={field} />
        <input value={cest} onChange={(event) => setCest(event.target.value)} placeholder="CEST" aria-label={`CEST de ${product.name}`} maxLength={9} disabled={busy} className={field} />
        <button type="submit" disabled={busy || !dirty} className="h-10 rounded-xl bg-primary-500 px-3 text-xs font-semibold text-white transition hover:bg-primary-600 disabled:opacity-40">
          Salvar
        </button>
      </form>
    </li>
  );
}
