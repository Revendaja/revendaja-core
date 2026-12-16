'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getFiscalOverview, saveFiscalCompany, updateFiscalPreferences } from '@/lib/api/fiscal';
import { getErrorMessage } from '@/lib/api/errors';
import { queryKeys } from '@/lib/api/queryKeys';
import type {
  FiscalCsc,
  FiscalModel,
  FiscalNumbering,
  FiscalPreferences,
  FiscalPrintFormat,
  FiscalRegime,
  FiscalSettings,
  SaveFiscalCompanyInput,
} from '@/lib/api/types';
import { MODEL_LABEL, REGIME_OPTIONS, UFS, formatTaxId, isValidCnpj, normalizeDocument } from '@/lib/utils/fiscal';
import { formatDateFull } from '@/lib/utils/sales';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Banner, Field, PageHeader, SubmitButton, TextInput, ToggleRow } from '@/components/products/FormParts';

const CARD = 'rounded-2xl border border-ink-100 bg-white p-5';
const SELECT =
  'h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm text-ink-900 outline-none transition focus:border-primary-500 disabled:opacity-60';

export default function FiscalSettingsPage() {
  const overviewQuery = useQuery({ queryKey: queryKeys.fiscalOverview(), queryFn: getFiscalOverview });
  const overview = overviewQuery.data;

  return (
    <div className="w-full">
      <PageHeader title="Configuração fiscal" subtitle="Sua empresa, o certificado digital e como as notas saem" backHref="/fiscal" />

      {overviewQuery.isPending && <div className="h-72 animate-pulse rounded-2xl border border-ink-100 bg-ink-50" />}

      {overviewQuery.isError && (
        <div className="rounded-2xl border border-ink-100 p-10 text-center">
          <p className="mb-3 text-sm font-medium text-danger">{getErrorMessage(overviewQuery.error)}</p>
          <button
            type="button"
            onClick={() => void overviewQuery.refetch()}
            className="rounded-lg bg-primary-500 px-4 py-2 text-xs font-semibold text-white hover:bg-primary-600"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {overview && !overview.available && (
        <div className={`${CARD} text-sm text-ink-600`}>
          A emissão de notas fiscais ainda não está disponível. Assim que for liberada, a configuração aparece aqui.
        </div>
      )}

      {overview?.available && !overview.planAllowed && (
        <div className={`${CARD} flex flex-col items-start gap-3`}>
          <p className="text-sm text-ink-600">A emissão de NFC-e e NF-e faz parte do plano Pro.</p>
          <Link href="/planos" className="rounded-xl bg-primary-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-primary-600">
            Ver planos
          </Link>
        </div>
      )}

      {overview?.available && (overview.planAllowed || overview.configured) && (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className={overview.settings ? 'lg:col-span-2' : 'lg:col-span-3'}>
            {/* A chave remonta o formulário quando a empresa passa a existir, já com os dados salvos. */}
            <CompanyForm key={overview.settings?.cnpj ?? 'nova'} settings={overview.settings} canSave={overview.planAllowed} />
          </div>
          {overview.settings && <Preferences settings={overview.settings} />}
        </div>
      )}
    </div>
  );
}

type CompanyFields = {
  cnpj: string;
  legalName: string;
  tradeName: string;
  stateRegistration: string;
  regime: FiscalRegime;
  email: string;
  phone: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
};

function initialFields(settings: FiscalSettings | null): CompanyFields {
  return {
    cnpj: settings ? formatTaxId(settings.cnpj) : '',
    legalName: settings?.legalName ?? '',
    tradeName: settings?.tradeName ?? '',
    stateRegistration: settings?.stateRegistration ?? '',
    regime: settings?.regime ?? 'mei',
    email: settings?.email ?? '',
    phone: settings?.phone ?? '',
    zipCode: settings?.zipCode ?? '',
    street: settings?.street ?? '',
    number: settings?.number ?? '',
    complement: settings?.complement ?? '',
    district: settings?.district ?? '',
    city: settings?.city ?? '',
    state: settings?.state ?? '',
  };
}

// Lê o .pfx escolhido e devolve o conteúdo em base64 (sem o prefixo "data:...;base64,").
function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo do certificado.'));
    reader.readAsDataURL(file);
  });
}

type Parsed<T> = { ok: true; value: T | undefined } | { ok: false; error: string };

// ID e código do CSC andam juntos: ou os dois, ou nenhum.
function parseCsc(id: string, code: string, label: string): Parsed<FiscalCsc> {
  if (!id.trim() && !code.trim()) return { ok: true, value: undefined };
  if (!/^\d{1,6}$/.test(id.trim()) || !code.trim()) {
    return { ok: false, error: `Preencha o ID (só números) e o código do CSC de ${label}, ou deixe os dois em branco.` };
  }
  return { ok: true, value: { id: id.trim(), code: code.trim() } };
}

function parseNumbering(series: string, next: string, label: string): Parsed<FiscalNumbering> {
  if (!series.trim() && !next.trim()) return { ok: true, value: undefined };
  if (!/^\d{1,3}$/.test(series.trim()) || !/^[1-9]\d{0,8}$/.test(next.trim())) {
    return { ok: false, error: `Na numeração da ${label}, informe a série e o próximo número, ou deixe os dois em branco.` };
  }
  return { ok: true, value: { series: series.trim(), nextNumber: Number(next) } };
}

function CompanyForm({ settings, canSave }: { settings: FiscalSettings | null; canSave: boolean }) {
  const queryClient = useQueryClient();
  const [fields, setFields] = useState(() => initialFields(settings));
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [csc, setCsc] = useState({ prodId: '', prodCode: '', testId: '', testCode: '' });
  const [numbering, setNumbering] = useState({ nfceSeries: '', nfceNext: '', nfeSeries: '', nfeNext: '' });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = (changes: Partial<CompanyFields>) => {
    setSaved(false);
    setFields((current) => ({ ...current, ...changes }));
  };

  const mutation = useMutation({
    mutationFn: saveFiscalCompany,
    onSuccess: () => {
      // A senha e o CSC não ficam na tela depois de enviados.
      setPassword('');
      setFile(null);
      setCsc({ prodId: '', prodCode: '', testId: '', testCode: '' });
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });
    },
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function validate(): { ok: true; input: SaveFiscalCompanyInput } | { ok: false; error: string } {
    const cnpj = normalizeDocument(fields.cnpj);
    if (!isValidCnpj(cnpj)) return { ok: false, error: 'CNPJ inválido. Confira os números.' };
    if (!fields.legalName.trim()) return { ok: false, error: 'Informe a razão social, como está no cartão CNPJ.' };
    if (normalizeDocument(fields.stateRegistration).length < 2) return { ok: false, error: 'Informe a inscrição estadual.' };
    const zipCode = fields.zipCode.replace(/\D/g, '');
    if (zipCode.length !== 8) return { ok: false, error: 'O CEP tem 8 números.' };
    if (!fields.street.trim() || !fields.number.trim() || !fields.district.trim() || !fields.city.trim() || !fields.state) {
      return { ok: false, error: 'Preencha o endereço completo: rua, número, bairro, cidade e estado.' };
    }
    if (!settings && !file) return { ok: false, error: 'Envie o certificado digital A1 (arquivo .pfx ou .p12).' };
    if (file && !password) return { ok: false, error: 'Informe a senha do certificado.' };

    const production = parseCsc(csc.prodId, csc.prodCode, 'produção');
    if (!production.ok) return production;
    const test = parseCsc(csc.testId, csc.testCode, 'teste');
    if (!test.ok) return test;
    const nfce = parseNumbering(numbering.nfceSeries, numbering.nfceNext, 'NFC-e');
    if (!nfce.ok) return nfce;
    const nfe = parseNumbering(numbering.nfeSeries, numbering.nfeNext, 'NF-e');
    if (!nfe.ok) return nfe;

    return {
      ok: true,
      input: {
        company: {
          cnpj,
          legalName: fields.legalName.trim(),
          tradeName: fields.tradeName.trim() || null,
          stateRegistration: fields.stateRegistration.trim(),
          regime: fields.regime,
          email: fields.email.trim() || null,
          phone: fields.phone.trim() || null,
          zipCode,
          street: fields.street.trim(),
          number: fields.number.trim(),
          complement: fields.complement.trim() || null,
          district: fields.district.trim(),
          city: fields.city.trim(),
          state: fields.state,
        },
        ...(production.value ? { cscProduction: production.value } : {}),
        ...(test.value ? { cscHomologation: test.value } : {}),
        ...(nfce.value || nfe.value ? { numbering: { nfce: nfce.value, nfe: nfe.value } } : {}),
      },
    };
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const result = validate();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    try {
      const certificate = file ? { base64: await readAsBase64(file), password } : undefined;
      mutation.mutate({ ...result.input, ...(certificate ? { certificate } : {}) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : getErrorMessage(cause));
    }
  }

  const disabled = mutation.isPending || !canSave;
  const text = (key: keyof CompanyFields, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label}>
      <TextInput {...props} value={fields[key]} onChange={(value) => set({ [key]: value })} aria-label={label} disabled={disabled || props.disabled} />
    </Field>
  );

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      <section className={CARD}>
        <h2 className="text-sm font-semibold text-ink-900">1. Sua empresa</h2>
        <p className="mb-4 mt-1 text-xs text-ink-400">Use os dados exatamente como estão no cartão CNPJ e na inscrição estadual.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {text('cnpj', 'CNPJ', { placeholder: '00.000.000/0000-00', maxLength: 18, disabled: settings !== null })}
          {text('stateRegistration', 'Inscrição estadual', { maxLength: 20 })}
          {text('legalName', 'Razão social', { maxLength: 60 })}
          {text('tradeName', 'Nome fantasia (opcional)', { maxLength: 60 })}
          <div className="sm:col-span-2">
            <Field label="Regime tributário" hint="Na dúvida, pergunte ao seu contador: isso muda os impostos da nota.">
              <select
                value={fields.regime}
                onChange={(event) => set({ regime: event.target.value as FiscalRegime })}
                aria-label="Regime tributário"
                disabled={disabled}
                className={SELECT}
              >
                {REGIME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {text('email', 'E-mail (opcional)', { type: 'email', maxLength: 120 })}
          {text('phone', 'Telefone (opcional)', { inputMode: 'tel', maxLength: 20 })}
          {text('zipCode', 'CEP', { inputMode: 'numeric', maxLength: 9 })}
          {text('number', 'Número', { maxLength: 60 })}
          <div className="sm:col-span-2">{text('street', 'Rua', { maxLength: 60 })}</div>
          {text('district', 'Bairro', { maxLength: 60 })}
          {text('complement', 'Complemento (opcional)', { maxLength: 60 })}
          {text('city', 'Cidade', { maxLength: 60 })}
          <Field label="Estado">
            <select value={fields.state} onChange={(event) => set({ state: event.target.value })} aria-label="Estado" disabled={disabled} className={SELECT}>
              <option value="">Selecione</option>
              {UFS.map((uf) => (
                <option key={uf}>{uf}</option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className={CARD}>
        <h2 className="text-sm font-semibold text-ink-900">2. Certificado digital A1</h2>
        <p className="mb-4 mt-1 text-xs text-ink-400">
          É o arquivo .pfx ou .p12 do e-CNPJ da empresa. Ele vai direto para o emissor que assina as notas: o Revendajá não guarda o arquivo nem a senha.
        </p>
        {settings && (
          <p className="mb-3 rounded-xl bg-success-soft px-3 py-2 text-xs font-medium text-success">
            Certificado enviado
            {settings.certificateExpiresAt ? `, válido até ${formatDateFull(settings.certificateExpiresAt)}` : ''}. Envie outro só para renovar.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={settings ? 'Novo certificado (opcional)' : 'Arquivo do certificado'}>
            {/* A chave limpa o campo de arquivo depois de salvar. */}
            <input
              key={file ? 'com-arquivo' : 'sem-arquivo'}
              type="file"
              accept=".pfx,.p12"
              aria-label="Arquivo do certificado"
              disabled={disabled}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="block w-full text-xs text-ink-600 file:mr-3 file:h-11 file:rounded-xl file:border-0 file:bg-ink-50 file:px-4 file:text-xs file:font-semibold file:text-ink-700"
            />
            {file && <p className="mt-1.5 truncate text-xs text-ink-400">{file.name}</p>}
          </Field>
          <Field label="Senha do certificado">
            <TextInput type="password" value={password} onChange={setPassword} aria-label="Senha do certificado" autoComplete="new-password" disabled={disabled} />
          </Field>
        </div>
      </section>

      <section className={CARD}>
        <h2 className="text-sm font-semibold text-ink-900">3. CSC (chave de segurança da NFC-e)</h2>
        <p className="mb-4 mt-1 text-xs leading-relaxed text-ink-400">
          O Código de Segurança do Contribuinte e o ID dele são gerados no portal da SEFAZ do seu estado (o contador costuma fazer isso). Há um para testes e outro para
          produção. Copie e cole: um caractere diferente faz a SEFAZ recusar a nota. Se você só vai emitir NF-e, pode deixar em branco.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={`ID do CSC de teste${settings?.hasCscHomologation ? ' (já enviado)' : ''}`}>
            <TextInput value={csc.testId} onChange={(testId) => setCsc({ ...csc, testId })} aria-label="ID do CSC de teste" placeholder="000001" maxLength={6} disabled={disabled} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="CSC de teste (homologação)">
              <TextInput value={csc.testCode} onChange={(testCode) => setCsc({ ...csc, testCode })} aria-label="CSC de teste" autoComplete="off" maxLength={100} disabled={disabled} />
            </Field>
          </div>
          <Field label={`ID do CSC de produção${settings?.hasCscProduction ? ' (já enviado)' : ''}`}>
            <TextInput value={csc.prodId} onChange={(prodId) => setCsc({ ...csc, prodId })} aria-label="ID do CSC de produção" placeholder="000001" maxLength={6} disabled={disabled} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="CSC de produção">
              <TextInput value={csc.prodCode} onChange={(prodCode) => setCsc({ ...csc, prodCode })} aria-label="CSC de produção" autoComplete="off" maxLength={100} disabled={disabled} />
            </Field>
          </div>
        </div>
      </section>

      <details className={CARD}>
        <summary className="cursor-pointer text-sm font-semibold text-ink-900">4. Numeração (só se você já emitia por outro sistema)</summary>
        <p className="mb-4 mt-2 text-xs text-ink-400">
          Vale para produção. Se nunca emitiu, deixe em branco: a numeração começa sozinha. Se já emitia, pegue a série e o próximo número com o contador, para não repetir nota.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Série da NFC-e">
            <TextInput value={numbering.nfceSeries} onChange={(nfceSeries) => setNumbering({ ...numbering, nfceSeries })} aria-label="Série da NFC-e" inputMode="numeric" maxLength={3} disabled={disabled} />
          </Field>
          <Field label="Próximo número da NFC-e">
            <TextInput value={numbering.nfceNext} onChange={(nfceNext) => setNumbering({ ...numbering, nfceNext })} aria-label="Próximo número da NFC-e" inputMode="numeric" maxLength={9} disabled={disabled} />
          </Field>
          <Field label="Série da NF-e">
            <TextInput value={numbering.nfeSeries} onChange={(nfeSeries) => setNumbering({ ...numbering, nfeSeries })} aria-label="Série da NF-e" inputMode="numeric" maxLength={3} disabled={disabled} />
          </Field>
          <Field label="Próximo número da NF-e">
            <TextInput value={numbering.nfeNext} onChange={(nfeNext) => setNumbering({ ...numbering, nfeNext })} aria-label="Próximo número da NF-e" inputMode="numeric" maxLength={9} disabled={disabled} />
          </Field>
        </div>
      </details>

      <div>
        {error && <Banner type="error" message={error} />}
        {saved && <Banner type="info" message="Dados da empresa salvos." />}
        {canSave ? (
          <SubmitButton disabled={mutation.isPending}>
            {mutation.isPending ? 'Conferindo com o emissor...' : settings ? 'Salvar alterações' : 'Cadastrar empresa'}
          </SubmitButton>
        ) : (
          <p className="text-xs text-ink-500">Para alterar a empresa, volte para o plano Pro. Suas notas continuam disponíveis em Notas fiscais.</p>
        )}
      </div>
    </form>
  );
}

const PRINT_OPTIONS: { value: FiscalPrintFormat; label: string }[] = [
  { value: 'mm80', label: 'Bobina 80 mm' },
  { value: 'mm58', label: 'Bobina 58 mm' },
  { value: 'a4', label: 'Folha A4' },
];

function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled: boolean;
}) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-ink-600">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={option.value === value}
            disabled={disabled}
            className={`h-9 rounded-full px-3.5 text-xs font-semibold transition disabled:opacity-60 ${
              option.value === value ? 'bg-primary-500 text-white' : 'bg-ink-50 text-ink-600 hover:bg-ink-100'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Preferences({ settings }: { settings: FiscalSettings }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [confirmingProduction, setConfirmingProduction] = useState(false);
  const closeConfirm = useCallback(() => setConfirmingProduction(false), []);

  const mutation = useMutation({
    mutationFn: updateFiscalPreferences,
    onSuccess: () => {
      setConfirmingProduction(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.fiscal() });
    },
    onError: (cause) => {
      setConfirmingProduction(false);
      setError(getErrorMessage(cause));
    },
  });

  function change(changes: Partial<FiscalPreferences> & { confirmProduction?: boolean }) {
    setError(null);
    mutation.mutate(changes);
  }

  const busy = mutation.isPending;
  const production = settings.environment === 'producao';

  return (
    <aside className="flex flex-col gap-4">
      <section className={`${CARD} flex flex-col gap-5`}>
        <h2 className="text-sm font-semibold text-ink-900">Como as notas saem</h2>
        {error && (
          <p role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        )}

        <ToggleRow
          title="Emitir nota automaticamente"
          description="Toda venda que ficar paga gera a nota sozinha. Em cada venda dá para escolher outro formato ou nenhuma nota."
          checked={settings.autoEmit}
          onChange={(autoEmit) => change({ autoEmit })}
          disabled={busy}
        />
        <Chips<FiscalModel>
          label="Formato padrão"
          options={[
            { value: 'nfce', label: MODEL_LABEL.nfce },
            { value: 'nfe', label: MODEL_LABEL.nfe },
          ]}
          value={settings.defaultModel}
          onChange={(defaultModel) => change({ defaultModel })}
          disabled={busy}
        />
        <Chips<FiscalPrintFormat>
          label="Impressão da NFC-e"
          options={PRINT_OPTIONS}
          value={settings.printFormat}
          onChange={(printFormat) => change({ printFormat })}
          disabled={busy}
        />
        <Chips<'03' | '04'>
          label="Cartão à vista entra na nota como"
          options={[
            { value: '03', label: 'Crédito' },
            { value: '04', label: 'Débito' },
          ]}
          value={settings.cardPaymentCode}
          onChange={(cardPaymentCode) => change({ cardPaymentCode })}
          disabled={busy}
        />
      </section>

      <section className={CARD}>
        <h2 className="text-sm font-semibold text-ink-900">Ambiente</h2>
        {production ? (
          <>
            <p className="mt-2 rounded-xl bg-success-soft px-3 py-2 text-xs font-medium text-success">Produção: as notas emitidas valem de verdade.</p>
            <button
              type="button"
              onClick={() => change({ environment: 'homologacao' })}
              disabled={busy}
              className="mt-3 h-10 w-full rounded-xl border border-ink-200 text-xs font-semibold text-ink-700 transition hover:bg-ink-50 disabled:opacity-60"
            >
              Voltar para o modo de teste
            </button>
          </>
        ) : (
          <>
            <p className="mt-2 rounded-xl bg-warning-soft px-3 py-2 text-xs font-medium text-warning">
              Modo de teste (homologação): as notas vão para a SEFAZ, mas não têm valor fiscal. Emita algumas aqui antes de ir para produção.
            </p>
            <button
              type="button"
              onClick={() => setConfirmingProduction(true)}
              disabled={busy}
              className="mt-3 h-10 w-full rounded-xl bg-primary-500 text-xs font-semibold text-white transition hover:bg-primary-600 disabled:opacity-60"
            >
              Passar para produção
            </button>
          </>
        )}
      </section>

      <Reform settings={settings} busy={busy} onSave={change} />

      {confirmingProduction && (
        <ConfirmDialog
          title="Passar para produção?"
          confirmLabel="Passar para produção"
          busy={busy}
          onCancel={closeConfirm}
          onConfirm={() => change({ environment: 'producao', confirmProduction: true })}
        >
          <p>A partir de agora as notas vão para a SEFAZ valendo de verdade, com o CNPJ da sua empresa, e geram imposto.</p>
          <p>Antes disso, confirme com o seu contador os grupos tributários e o NCM dos produtos.</p>
        </ConfirmDialog>
      )}
    </aside>
  );
}

function parseRate(value: string): number | null {
  const number = Number(value.trim().replace(',', '.'));
  return value.trim() !== '' && number >= 0 && number <= 100 ? number : null;
}

const formatRate = (value: number) => String(value).replace('.', ',');

function Reform({
  settings,
  busy,
  onSave,
}: {
  settings: FiscalSettings;
  busy: boolean;
  onSave: (changes: Partial<FiscalPreferences>) => void;
}) {
  const [cbs, setCbs] = useState(() => formatRate(settings.cbsRate));
  const [state, setState] = useState(() => formatRate(settings.ibsStateRate));
  const [city, setCity] = useState(() => formatRate(settings.ibsCityRate));
  const [error, setError] = useState<string | null>(null);

  function save(event: React.FormEvent) {
    event.preventDefault();
    const cbsRate = parseRate(cbs);
    const ibsStateRate = parseRate(state);
    const ibsCityRate = parseRate(city);
    if (cbsRate === null || ibsStateRate === null || ibsCityRate === null) {
      setError('As alíquotas vão de 0 a 100. Ex.: 0,9');
      return;
    }
    setError(null);
    onSave({ cbsRate, ibsStateRate, ibsCityRate });
  }

  return (
    <section className={CARD}>
      <h2 className="text-sm font-semibold text-ink-900">Reforma Tributária (IBS e CBS)</h2>
      <p className="mb-4 mt-2 text-xs leading-relaxed text-ink-400">
        Novos campos da nota. Já valem para o regime normal e passam a valer para o Simples Nacional em 2027. O MEI não preenche. A data de ligar e as alíquotas você confirma com o
        seu contador.
      </p>
      {settings.regime === 'mei' ? (
        <p className="text-xs text-ink-500">Sua empresa é MEI: esses campos não vão na nota.</p>
      ) : (
        <>
          <ToggleRow title="Informar IBS e CBS na nota" checked={settings.ibsCbsEnabled} onChange={(ibsCbsEnabled) => onSave({ ibsCbsEnabled })} disabled={busy} />
          {settings.ibsCbsEnabled && (
            <form onSubmit={save} noValidate className="mt-4 flex flex-col gap-3">
              <Field label="CBS (%)">
                <TextInput value={cbs} onChange={setCbs} aria-label="Alíquota da CBS" inputMode="decimal" disabled={busy} />
              </Field>
              <Field label="IBS estadual (%)">
                <TextInput value={state} onChange={setState} aria-label="Alíquota do IBS estadual" inputMode="decimal" disabled={busy} />
              </Field>
              <Field label="IBS municipal (%)" error={error}>
                <TextInput value={city} onChange={setCity} aria-label="Alíquota do IBS municipal" inputMode="decimal" disabled={busy} />
              </Field>
              <SubmitButton disabled={busy}>Salvar alíquotas</SubmitButton>
            </form>
          )}
        </>
      )}
    </section>
  );
}
