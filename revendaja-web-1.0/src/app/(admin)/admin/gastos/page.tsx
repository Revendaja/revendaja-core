'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getAdminCosts,
  updateAdminCostSettings,
  type AdminCosts,
  type CostLevel,
  type CostLimitKey,
  type CostService,
  type CostServiceId,
  type CostSettings,
} from '@/lib/api/admin';
import { getErrorMessage } from '@/lib/api/errors';
import { Card, CardHeader } from '@/components/dashboard/overview/ui';
import { Badge, Meter, PageHeader, QueryState, formatBrl, formatPeriod } from '@/components/admin/ui';

const QUERY_KEY = ['admin', 'costs'];

type Tone = 'neutral' | 'good' | 'warn' | 'bad';

const LEVELS: Record<CostLevel, { label: string; tone: Tone }> = {
  none: { label: 'sem limite', tone: 'neutral' },
  ok: { label: 'dentro do limite', tone: 'good' },
  attention: { label: 'perto do limite', tone: 'warn' },
  forecast: { label: 'vai passar do limite', tone: 'warn' },
  over: { label: 'passou do limite', tone: 'bad' },
};

// O que fazer para um serviço começar a aparecer na página.
const CONNECT: Record<CostServiceId, { steps: string[]; env: string }> = {
  neon: {
    steps: ['Em console.neon.tech, abra Account settings → API keys e crie uma chave.', 'O ID do projeto está nas configurações (Settings) do projeto.'],
    env: 'MONITOR_NEON_API_KEY=napi_...\nMONITOR_NEON_PROJECT_ID=...',
  },
  fly: {
    steps: ['No terminal: fly auth login', 'Depois: fly tokens create readonly --name monitor', 'Cole o token inteiro que aparecer.'],
    env: 'MONITOR_FLY_TOKEN=FlyV1 fm2_...',
  },
  upstash: {
    steps: ['Em console.upstash.com, abra Account → API keys.', 'Crie uma chave do tipo Read Only.'],
    env: 'MONITOR_UPSTASH_EMAIL=email-da-sua-conta\nMONITOR_UPSTASH_API_KEY=...',
  },
  s3: {
    steps: ['Usa as mesmas chaves que o app já usa para guardar as imagens.'],
    env: 'AWS_REGION=...\nAWS_ACCESS_KEY_ID=...\nAWS_SECRET_ACCESS_KEY=...\nS3_BUCKET_NAME=...',
  },
  openai: {
    steps: ['Usa a mesma chave do assistente de IA.'],
    env: 'OPENAI_API_KEY=...',
  },
};

function verdict(total: AdminCosts['total']): string {
  const { limitBrl, forecastBrl, spentBrl } = total;
  switch (total.level) {
    case 'none':
      return 'Defina um limite logo abaixo para ser avisado por e-mail antes de a conta crescer.';
    case 'over':
      return `Você já passou do limite em ${formatBrl(spentBrl - limitBrl!)}.`;
    case 'forecast':
      return `Nesse ritmo o mês fecha ${formatBrl(forecastBrl - limitBrl!)} acima do seu limite.`;
    case 'attention':
      return `Nesse ritmo o mês fecha perto do limite, com ${formatBrl(limitBrl! - forecastBrl)} de folga.`;
    case 'ok':
      return `Tudo certo: nesse ritmo sobram ${formatBrl(limitBrl! - forecastBrl)} até o seu limite.`;
  }
}

const TONE_BOX: Record<Tone, string> = {
  neutral: 'bg-ink-50 text-ink-600',
  good: 'bg-success-soft text-success',
  warn: 'bg-warning-soft text-warning',
  bad: 'bg-danger-soft text-danger',
};

export default function AdminSpendingPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: () => getAdminCosts() });
  const refresh = useMutation({
    mutationFn: () => getAdminCosts(true),
    onSuccess: (data) => queryClient.setQueryData(QUERY_KEY, data),
  });

  const data = query.data;
  if (!data) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Gastos" subtitle="Quanto você já gastou neste mês e quanto vai dar até o fim dele." />
        <QueryState loading={query.isLoading} error={query.error ? getErrorMessage(query.error) : null} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const { total } = data;
  const level = LEVELS[total.level];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Gastos"
        subtitle={`Quanto você já gastou em ${formatPeriod(data.month)} e quanto vai dar até o fim do mês.`}
        right={
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            className="rounded-lg border border-ink-200 bg-white px-3 py-1.5 text-[13px] font-medium text-ink-700 hover:bg-ink-50 disabled:opacity-60"
          >
            {refresh.isPending ? 'Atualizando…' : 'Atualizar'}
          </button>
        }
      />

      {refresh.isError && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">
          {getErrorMessage(refresh.error)}
        </p>
      )}

      <Card>
        <div className="grid gap-5 sm:grid-cols-3">
          <div>
            <p className="text-[12px] font-medium text-ink-500">Previsão para o mês</p>
            <p className="mt-1 text-4xl font-semibold tracking-tight text-ink-900" data-testid="total-forecast">
              {formatBrl(total.forecastBrl)}
            </p>
          </div>
          <div>
            <p className="text-[12px] font-medium text-ink-500">Gasto até agora</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-ink-900" data-testid="total-spent">
              {formatBrl(total.spentBrl)}
            </p>
          </div>
          <div>
            <p className="text-[12px] font-medium text-ink-500">Seu limite</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-ink-900">
              {total.limitBrl === null ? <span className="text-ink-400">não definido</span> : formatBrl(total.limitBrl)}
            </p>
          </div>
        </div>
        {total.limitBrl !== null && (
          <div className="mt-4">
            <Meter value={total.spentBrl} max={total.limitBrl} tone={level.tone} />
          </div>
        )}
        <p className={`mt-4 rounded-xl px-3 py-2 text-[13px] ${TONE_BOX[level.tone]}`}>{verdict(total)}</p>
        {total.missing.length > 0 && (
          <p className="mt-2 text-[12px] text-ink-500">Ainda fora desta soma: {total.missing.join(', ')}.</p>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {data.services.map((service) => (
          <ServiceCard key={service.id} service={service} />
        ))}
      </div>

      {/* A chave recomeça o formulário com os valores gravados sempre que eles mudam. */}
      <SettingsForm key={JSON.stringify(data.settings)} settings={data.settings} recipients={data.recipients} />
    </div>
  );
}

function ServiceCard({ service }: { service: CostService }) {
  const level = LEVELS[service.level];

  return (
    <Card>
      <section aria-label={service.name}>
        <CardHeader
          title={service.name}
          right={
            service.status === 'ok' ? (
              <Badge tone={level.tone}>{level.label}</Badge>
            ) : service.status === 'error' ? (
              <Badge tone="bad">com problema</Badge>
            ) : (
              <Badge>não conectado</Badge>
            )
          }
        />

        {service.status === 'ok' && service.spentBrl !== null && service.forecastBrl !== null && (
          <>
            <div className="mt-3 flex items-baseline justify-between gap-3">
              <p className="text-2xl font-semibold tracking-tight text-ink-900">
                {formatBrl(service.spentBrl)}
                <span className="ml-1.5 text-[12px] font-normal text-ink-400">até agora</span>
              </p>
              <p className="text-right text-[13px] text-ink-600">
                previsão <span className="font-semibold text-ink-900">{formatBrl(service.forecastBrl)}</span>
              </p>
            </div>
            {service.limitBrl !== null && (
              <div className="mt-2">
                <Meter value={service.spentBrl} max={service.limitBrl} tone={level.tone} />
                <p className="mt-1 text-right text-[11px] text-ink-400">limite de {formatBrl(service.limitBrl, 0)}</p>
              </div>
            )}
            <ul className="mt-3 divide-y divide-ink-100 border-t border-ink-100">
              {service.lines.map((line, index) => (
                <li key={`${line.label}-${index}`} className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
                  <span className="min-w-0 text-ink-600">{line.label}</span>
                  {line.brl !== null && <span className="shrink-0 font-medium tabular-nums text-ink-900">{formatBrl(line.brl)}</span>}
                </li>
              ))}
            </ul>
            {service.warnings.map((warning) => (
              <p key={warning} className="mt-2 text-[12px] text-ink-500">
                {warning}
              </p>
            ))}
            <p className="mt-2 text-[11px] text-ink-400">
              {service.kind === 'billed' ? 'Valor informado pelo próprio serviço.' : 'Valor calculado a partir do uso e da tabela de preços.'}
            </p>
          </>
        )}

        {service.status === 'error' && (
          <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger">
            {service.error}
          </p>
        )}

        {service.status === 'not_configured' && <HowToConnect id={service.id} />}
      </section>
    </Card>
  );
}

function HowToConnect({ id }: { id: CostServiceId }) {
  const { steps, env } = CONNECT[id];
  return (
    <div className="mt-3 text-[13px] text-ink-600">
      <p className="font-medium text-ink-900">Para conectar:</p>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
        <li>Coloque nas variáveis do servidor e reinicie:</li>
      </ol>
      <pre className="mt-2 overflow-x-auto rounded-xl bg-ink-50 p-3 text-[12px] text-ink-800">{env}</pre>
    </div>
  );
}

const LIMIT_FIELDS: { key: CostLimitKey; label: string }[] = [
  { key: 'total', label: 'Tudo somado' },
  { key: 'neon', label: 'Banco de dados (Neon)' },
  { key: 'fly', label: 'Servidor (Fly.io)' },
  { key: 'upstash', label: 'Fila (Upstash)' },
  { key: 's3', label: 'Imagens (S3)' },
  { key: 'openai', label: 'Assistente de IA (OpenAI)' },
];

const toText = (value: number | null) => (value === null ? '' : String(value).replace('.', ','));

// "1.500,50" → 1500.5. null = campo vazio; undefined = não é um valor válido.
function parseAmount(text: string): number | null | undefined {
  const clean = text.trim();
  if (!clean) return null;
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  if (!/^\d+(\.\d+)?$/.test(normalized)) return undefined;
  const value = Number(normalized);
  return value > 0 ? value : undefined;
}

const INPUT = 'flex h-9 items-center rounded-lg border border-ink-200 bg-white px-2 focus-within:border-primary-500';

function SettingsForm({ settings, recipients }: { settings: CostSettings; recipients: string[] }) {
  const queryClient = useQueryClient();
  const [rate, setRate] = useState(() => toText(settings.usdBrl));
  const [limits, setLimits] = useState<Record<CostLimitKey, string>>(
    () => Object.fromEntries(LIMIT_FIELDS.map(({ key }) => [key, toText(settings.limits[key])])) as Record<CostLimitKey, string>,
  );
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: updateAdminCostSettings,
    onSuccess: (data) => queryClient.setQueryData(QUERY_KEY, data),
    onError: (cause) => setError(getErrorMessage(cause)),
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const usdBrl = parseAmount(rate);
    if (!usdBrl || usdBrl < 1 || usdBrl > 50) {
      setError('Confira a cotação do dólar. Ex.: 5,40');
      return;
    }
    const parsed = {} as CostSettings['limits'];
    for (const { key, label } of LIMIT_FIELDS) {
      const value = parseAmount(limits[key]);
      if (value === undefined) {
        setError(`Confira o limite de "${label}". Use um valor em reais, como 200, ou deixe em branco.`);
        return;
      }
      parsed[key] = value;
    }
    mutation.mutate({ usdBrl, limits: parsed });
  }

  return (
    <Card>
      <CardHeader title="Limites e avisos" />
      <p className="mt-1 text-[13px] text-ink-500">
        Você recebe um e-mail quando um gasto chega em 80% do limite, quando passa dele e quando a previsão do mês passa dele. Em branco = sem aviso.
      </p>
      <form onSubmit={submit} noValidate className="mt-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LIMIT_FIELDS.map(({ key, label }) => (
            <label key={key} className="flex flex-col gap-1 text-[12px] font-medium text-ink-600">
              {label}
              <span className={INPUT}>
                <span className="mr-1 font-normal text-ink-400">R$</span>
                <input
                  value={limits[key]}
                  onChange={(event) => setLimits({ ...limits, [key]: event.target.value })}
                  inputMode="decimal"
                  placeholder="sem limite"
                  aria-label={`Limite de ${label}`}
                  disabled={mutation.isPending}
                  className="h-full min-w-0 flex-1 bg-transparent text-[13px] font-normal text-ink-900 outline-none placeholder:text-ink-300"
                />
                <span className="ml-1 font-normal text-ink-400">/mês</span>
              </span>
            </label>
          ))}
          <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-600">
            Cotação do dólar
            <span className={INPUT}>
              <span className="mr-1 font-normal text-ink-400">R$</span>
              <input
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                inputMode="decimal"
                aria-label="Cotação do dólar"
                disabled={mutation.isPending}
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] font-normal text-ink-900 outline-none"
              />
            </span>
            <span className="text-[11px] font-normal text-ink-400">Os serviços cobram em dólar. Se quiser, já some o IOF do cartão.</span>
          </label>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-[13px] text-danger">
            {error}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[12px] text-ink-400">
            {recipients.length > 0 ? `Os avisos vão para ${recipients.join(', ')}. ` : 'Nenhuma conta de administradora para receber os avisos. '}
            A conferência roda de 6 em 6 horas, no servidor de produção.
          </p>
          <button type="submit" disabled={mutation.isPending} className="h-9 rounded-lg bg-primary-500 px-4 text-[13px] font-semibold text-white transition hover:bg-primary-600 disabled:opacity-60">
            {mutation.isPending ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </Card>
  );
}
