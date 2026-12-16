import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { env } from '../../config/env';
import { usagePeriod } from '../ai/ai.period';
import { projectUsage } from './costs.month';
import { costsRepository, type CostsRepository } from './costs.repository';
import type { CostLine, CostSource, Measurement, MonthWindow } from './costs.types';

// De onde vem cada número da página Gastos: uma fonte por provedor. Todas só LEEM.
// Os preços são de dezembro de 2026, em dólar; se um provedor mudar a tabela, é aqui que se atualiza.

const MINUTE = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

// Falha com mensagem pronta para a tela (chave recusada, provedor fora do ar...).
export class SourceError extends Error {}

type Fetch = typeof fetch;
const defaultFetch: Fetch = (...args) => fetch(...args);

async function getJson(
  fetchFn: Fetch,
  provider: string,
  url: string,
  authorization: string,
): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      headers: { Accept: 'application/json', Authorization: authorization },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    // Sem repassar o erro original: ele pode carregar os cabeçalhos com a chave.
    throw new SourceError(`${provider} não respondeu. Tente atualizar daqui a pouco.`);
  }
  return { status: response.status, body: await response.json().catch(() => null) };
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');
const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const fmt = (value: number, digits = 0) =>
  value.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const gb = (value: number) => (value < 1 ? `${fmt(value * 1000)} MB` : `${fmt(value, 1)} GB`);

// --- Neon ----------------------------------------------------------------------
// https://neon.com/pricing · https://neon.com/docs/guides/consumption-metrics

const NEON = {
  computePerCuHour: { launch: 0.106, scale: 0.222 },
  storagePerGbMonth: 0.35,
  historyPerGbMonth: 0.2,
  snapshotPerGbMonth: 0.09,
  egressPerGb: 0.09,
  egressIncludedGb: 500,
  extraBranchPerMonth: 1.5,
  free: { computeCuHours: 100, egressGb: 5 },
};

const NEON_METRICS = [
  'compute_unit_seconds',
  'root_branch_bytes_month',
  'child_branch_bytes_month',
  'instant_restore_bytes_month',
  'snapshot_storage_bytes_month',
  'public_network_transfer_bytes',
  'extra_branches_month',
];

interface NeonProject {
  org_id?: string;
  compute_time_seconds?: number;
  data_transfer_bytes?: number;
}

interface NeonUsage {
  projects?: {
    periods?: {
      period_plan?: string;
      consumption?: { metrics?: { metric_name: string; value: number }[] }[];
    }[];
  }[];
}

export function neonSource(
  config: { apiKey?: string; projectId?: string; url: string },
  fetchFn: Fetch = defaultFetch,
): CostSource {
  const base = trimSlash(config.url);
  const get = (path: string) => getJson(fetchFn, 'O Neon', base + path, `Bearer ${config.apiKey}`);

  function freePlan(project: NeonProject, month: MonthWindow): Measurement {
    const hours = num(project.compute_time_seconds) / 3600;
    const egress = num(project.data_transfer_bytes) / 1e9;
    const warnings: string[] = [];
    if (projectUsage(hours, month) > NEON.free.computeCuHours) {
      warnings.push(
        `Nesse ritmo você passa das ${NEON.free.computeCuHours} horas grátis antes do fim do mês. No plano gratuito o Neon desliga o banco quando o limite acaba.`,
      );
    }
    if (projectUsage(egress, month) > NEON.free.egressGb) {
      warnings.push(
        `Nesse ritmo você passa dos ${NEON.free.egressGb} GB de tráfego grátis. No plano gratuito o Neon desliga o banco quando o limite acaba.`,
      );
    }
    return {
      spentUsd: 0,
      forecastUsd: 0,
      warnings,
      lines: [
        { label: 'Plano gratuito', usd: 0 },
        {
          label: `Banco ligado: cerca de ${fmt(hours)} de ${NEON.free.computeCuHours} horas grátis`,
          usd: null,
        },
        { label: `Tráfego: ${gb(egress)} de ${NEON.free.egressGb} GB grátis`, usd: null },
      ],
    };
  }

  return {
    id: 'neon',
    name: 'Banco de dados (Neon)',
    kind: 'estimated',
    // O Neon atualiza o consumo a cada ~15 minutos.
    ttlMs: 15 * MINUTE,
    isConfigured: () => Boolean(config.apiKey && config.projectId),

    async measure(month) {
      const id = encodeURIComponent(config.projectId ?? '');
      const found = await get(`/projects/${id}`);
      if (found.status === 401 || found.status === 403) {
        throw new SourceError('O Neon recusou a chave. Confira MONITOR_NEON_API_KEY.');
      }
      if (found.status === 404) {
        throw new SourceError('O Neon não achou esse projeto. Confira MONITOR_NEON_PROJECT_ID.');
      }
      if (found.status !== 200) throw new SourceError(`O Neon respondeu com erro ${found.status}.`);
      const project = ((found.body as { project?: NeonProject } | null)?.project ??
        {}) as NeonProject;
      if (!project.org_id) return freePlan(project, month);

      const query = new URLSearchParams({
        from: month.start.toISOString(),
        to: month.now.toISOString(),
        granularity: 'daily',
        org_id: project.org_id,
        project_ids: config.projectId ?? '',
        metrics: NEON_METRICS.join(','),
      });
      const usage = await get(`/consumption_history/v2/projects?${query}`);
      // O consumo faturável só existe nos planos pagos: no gratuito o Neon responde 403.
      if (usage.status === 403) return freePlan(project, month);
      if (usage.status !== 200) {
        throw new SourceError(`O Neon respondeu com erro ${usage.status} ao pedir o consumo.`);
      }

      const totals: Record<string, number> = {};
      let plan = 'launch';
      for (const entry of (usage.body as NeonUsage | null)?.projects ?? []) {
        for (const period of entry.periods ?? []) {
          if (period.period_plan) plan = period.period_plan.toLowerCase();
          for (const slot of period.consumption ?? []) {
            for (const metric of slot.metrics ?? []) {
              totals[metric.metric_name] = (totals[metric.metric_name] ?? 0) + num(metric.value);
            }
          }
        }
      }
      const total = (name: string) => totals[name] ?? 0;

      const hours = total('compute_unit_seconds') / 3600;
      const computeRate = plan.includes('scale')
        ? NEON.computePerCuHour.scale
        : NEON.computePerCuHour.launch;
      const storage = (total('root_branch_bytes_month') + total('child_branch_bytes_month')) / 1e9;
      const history = total('instant_restore_bytes_month') / 1e9;
      const snapshots = total('snapshot_storage_bytes_month') / 1e9;
      const egress = total('public_network_transfer_bytes') / 1e9;
      const branches = total('extra_branches_month');
      const egressCost = (value: number) =>
        Math.max(0, value - NEON.egressIncludedGb) * NEON.egressPerGb;

      const compute = hours * computeRate;
      const storageCost = storage * NEON.storagePerGbMonth;
      const historyCost = history * NEON.historyPerGbMonth;
      const snapshotCost = snapshots * NEON.snapshotPerGbMonth;
      const branchCost = branches * NEON.extraBranchPerMonth;
      const accruing = compute + storageCost + historyCost + snapshotCost + branchCost;

      const lines: CostLine[] = [
        { label: `Banco ligado: ${fmt(hours, 1)} horas de computação`, usd: compute },
        { label: `Dados guardados: ${gb(projectUsage(storage, month))}`, usd: storageCost },
      ];
      if (history > 0) lines.push({ label: 'Histórico para restaurar o banco', usd: historyCost });
      if (snapshots > 0) lines.push({ label: 'Backups manuais', usd: snapshotCost });
      if (branches > 0) lines.push({ label: 'Branches extras', usd: branchCost });
      lines.push({
        label: `Tráfego: ${gb(egress)} (${NEON.egressIncludedGb} GB inclusos)`,
        usd: egressCost(egress),
      });

      return {
        spentUsd: accruing + egressCost(egress),
        forecastUsd: projectUsage(accruing, month) + egressCost(projectUsage(egress, month)),
        lines,
        warnings: [],
      };
    },
  };
}

// --- Fly.io --------------------------------------------------------------------
// https://fly.io/docs/about/pricing · o Fly não tem API de fatura: calculamos pelas máquinas.

const FLY = {
  // shared-cpu-1x com 256 MB em Ashburn; com 1 GB dá os US$ 6,70 da tabela deles.
  sharedCpuPerMonth: 2.2,
  includedMbPerCpu: 256,
  extraRamPerGbMonth: 6,
  volumePerGbMonth: 0.15,
  // Multiplicador de região. O de São Paulo não está na doc oficial: é o valor publicado por terceiros.
  region: { iad: 1, ewr: 1, gru: 1.615 } as Record<string, number>,
  maxApps: 20,
};

interface FlyMachine {
  state?: string;
  region?: string;
  created_at?: string;
  config?: { guest?: { cpu_kind?: string; cpus?: number; memory_mb?: number } };
}

interface FlyVolume {
  size_gb?: number;
  state?: string;
}

// Preço de um mês inteiro de uma máquina ligada. null = tipo que não sabemos calcular.
export function flyMachinePrice(machine: FlyMachine): number | null {
  const guest = machine.config?.guest;
  if (!guest || (guest.cpu_kind && guest.cpu_kind !== 'shared')) return null;
  const cpus = guest.cpus ?? 1;
  const extraMb = Math.max(0, (guest.memory_mb ?? 0) - FLY.includedMbPerCpu * cpus);
  const base = cpus * FLY.sharedCpuPerMonth + (extraMb / 1024) * FLY.extraRamPerGbMonth;
  return base * (FLY.region[machine.region ?? ''] ?? 1);
}

function flyAuthSchemes(token: string): string[] {
  if (/^(FlyV1|Bearer) /.test(token)) return [token];
  // Token de `fly tokens create` usa FlyV1; o de `fly auth token` usa Bearer. Tentamos o provável primeiro.
  return /^fm[12]/.test(token)
    ? [`FlyV1 ${token}`, `Bearer ${token}`]
    : [`Bearer ${token}`, `FlyV1 ${token}`];
}

export function flySource(
  config: { token?: string; org: string; url: string },
  fetchFn: Fetch = defaultFetch,
): CostSource {
  const base = trimSlash(config.url);

  async function get(path: string): Promise<unknown> {
    let status = 401;
    for (const authorization of flyAuthSchemes(config.token ?? '')) {
      const response = await getJson(fetchFn, 'O Fly', base + path, authorization);
      if (response.status === 200) return response.body;
      status = response.status;
      if (status !== 401) break;
    }
    if (status === 401 || status === 403) {
      throw new SourceError('O Fly recusou o token. Confira MONITOR_FLY_TOKEN.');
    }
    if (status === 404) {
      throw new SourceError('O Fly não achou essa organização. Confira MONITOR_FLY_ORG.');
    }
    throw new SourceError(`O Fly respondeu com erro ${status}.`);
  }

  return {
    id: 'fly',
    name: 'Servidor (Fly.io)',
    kind: 'estimated',
    ttlMs: 15 * MINUTE,
    isConfigured: () => Boolean(config.token),

    async measure(month) {
      const list = (await get(`/v1/apps?org_slug=${encodeURIComponent(config.org)}`)) as {
        apps?: { name: string }[];
      } | null;
      const apps = (list?.apps ?? []).slice(0, FLY.maxApps);
      const monthMs = month.end.getTime() - month.start.getTime();

      const perApp = await Promise.all(
        apps.map(async ({ name }) => {
          const path = `/v1/apps/${encodeURIComponent(name)}`;
          const [machines, volumes] = await Promise.all([
            get(`${path}/machines`),
            get(`${path}/volumes`),
          ]);
          return {
            name,
            machines: (Array.isArray(machines) ? machines : []) as FlyMachine[],
            volumes: (Array.isArray(volumes) ? volumes : []) as FlyVolume[],
          };
        }),
      );

      const lines: CostLine[] = [];
      const warnings: string[] = [];
      let spent = 0;
      let forecast = 0;
      let stopped = 0;
      let unknown = 0;

      for (const app of perApp) {
        for (const machine of app.machines) {
          if (machine.state === 'destroyed') continue;
          if (machine.state !== 'started') {
            stopped += 1;
            continue;
          }
          const price = flyMachinePrice(machine);
          if (price === null) {
            unknown += 1;
            continue;
          }
          // A API não conta por quanto tempo a máquina ficou ligada: assumimos desde que ela existe.
          const created = machine.created_at ? Date.parse(machine.created_at) : NaN;
          const since = Math.max(month.start.getTime(), Number.isFinite(created) ? created : 0);
          const usd = price * (Math.max(0, month.now.getTime() - since) / monthMs);
          spent += usd;
          forecast += price * ((month.end.getTime() - since) / monthMs);
          const memory = gb((machine.config?.guest?.memory_mb ?? 0) / 1000);
          lines.push({
            label: `${app.name}: máquina ligada, ${memory}, região ${machine.region ?? '?'}`,
            usd,
          });
        }
        const volumeGb = app.volumes
          .filter((volume) => volume.state !== 'pending_destroy')
          .reduce((sum, volume) => sum + num(volume.size_gb), 0);
        if (volumeGb > 0) {
          const full = volumeGb * FLY.volumePerGbMonth;
          spent += full * month.elapsed;
          forecast += full;
          lines.push({
            label: `${app.name}: ${fmt(volumeGb)} GB de disco`,
            usd: full * month.elapsed,
          });
        }
      }

      if (lines.length === 0) lines.push({ label: 'Nenhuma máquina ligada', usd: 0 });
      if (stopped > 0) {
        warnings.push(
          `${stopped} máquina(s) parada(s). Parada ainda cobra o disco dela: se não usa, apague.`,
        );
      }
      if (unknown > 0) {
        warnings.push(
          `${unknown} máquina(s) de CPU dedicada não entraram na conta. Confira no painel do Fly.`,
        );
      }
      warnings.push('Aproximado: não inclui tráfego de saída nem IP dedicado.');

      return { spentUsd: spent, forecastUsd: forecast, lines, warnings };
    },
  };
}

// --- Upstash -------------------------------------------------------------------
// https://upstash.com/docs/devops/developer-api/redis/get_database_stats

interface UpstashDatabase {
  database_id: string;
  database_name?: string;
  type?: string;
  budget?: number;
}

interface UpstashStats {
  total_monthly_billing?: number;
  total_monthly_requests?: number;
}

export function upstashSource(
  config: { email?: string; apiKey?: string; url: string },
  fetchFn: Fetch = defaultFetch,
): CostSource {
  const base = trimSlash(config.url);

  async function get(path: string): Promise<unknown> {
    const basic = Buffer.from(`${config.email}:${config.apiKey}`).toString('base64');
    const response = await getJson(fetchFn, 'O Upstash', base + path, `Basic ${basic}`);
    if (response.status === 401 || response.status === 403) {
      throw new SourceError(
        'O Upstash recusou a chave. Confira MONITOR_UPSTASH_EMAIL e MONITOR_UPSTASH_API_KEY.',
      );
    }
    if (response.status !== 200) {
      throw new SourceError(`O Upstash respondeu com erro ${response.status}.`);
    }
    return response.body;
  }

  return {
    id: 'upstash',
    name: 'Fila (Upstash Redis)',
    kind: 'billed',
    ttlMs: 15 * MINUTE,
    isConfigured: () => Boolean(config.email && config.apiKey),

    async measure(month) {
      const list = await get('/v2/redis/databases');
      const databases = (Array.isArray(list) ? list : []) as UpstashDatabase[];
      const stats = await Promise.all(
        databases.map((db) => get(`/v2/redis/stats/${encodeURIComponent(db.database_id)}`)),
      );

      const lines: CostLine[] = [];
      const warnings: string[] = [];
      let spent = 0;
      let forecast = 0;
      databases.forEach((db, index) => {
        const data = (stats[index] ?? {}) as UpstashStats;
        const name = db.database_name || db.database_id;
        const billed = num(data.total_monthly_billing);
        const commands = num(data.total_monthly_requests);
        const perCommand = db.type === 'payg' || db.type === 'paid';
        spent += billed;
        forecast += perCommand ? projectUsage(billed, month) : billed;
        lines.push({
          label: `${name}: ${fmt(commands)} comandos (~${fmt(projectUsage(commands, month))} até o fim do mês)`,
          usd: billed,
        });
        if (perCommand && !(num(db.budget) > 0)) {
          warnings.push(
            `"${name}" cobra por comando e está sem teto de gasto. No painel do Upstash dá pra definir um em Budget.`,
          );
        }
      });
      if (lines.length === 0) lines.push({ label: 'Nenhum banco Redis nessa conta', usd: 0 });

      return { spentUsd: spent, forecastUsd: forecast, lines, warnings };
    },
  };
}

// --- S3 ------------------------------------------------------------------------

const S3_PRICE_PER_GB_MONTH: Record<string, number> = {
  'sa-east-1': 0.0405,
  'us-east-1': 0.023,
  'us-east-2': 0.023,
};
// Teto de páginas de 1.000 arquivos por leitura, para um bucket enorme não travar a página.
const S3_MAX_PAGES = 500;

export interface BucketSize {
  objects: number;
  bytes: number;
  truncated: boolean;
}

async function measureBucket(): Promise<BucketSize> {
  const client = new S3Client({
    region: env.AWS_REGION,
    credentials: {
      accessKeyId: env.AWS_ACCESS_KEY_ID!,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY!,
    },
  });
  let objects = 0;
  let bytes = 0;
  let token: string | undefined;
  for (let page = 0; page < S3_MAX_PAGES; page += 1) {
    const result = await client.send(
      new ListObjectsV2Command({ Bucket: env.S3_BUCKET_NAME, ContinuationToken: token }),
    );
    for (const object of result.Contents ?? []) {
      objects += 1;
      bytes += object.Size ?? 0;
    }
    token = result.NextContinuationToken;
    if (!token) return { objects, bytes, truncated: false };
  }
  return { objects, bytes, truncated: true };
}

export function s3Source(
  config: { configured: boolean; region?: string },
  measureSize: () => Promise<BucketSize> = measureBucket,
): CostSource {
  return {
    id: 's3',
    name: 'Imagens (Amazon S3)',
    kind: 'estimated',
    // Listar o bucket inteiro é a leitura mais cara daqui, e o tamanho muda devagar.
    ttlMs: 6 * 60 * MINUTE,
    isConfigured: () => config.configured,

    async measure(month) {
      let size: BucketSize;
      try {
        size = await measureSize();
      } catch (error) {
        const name = (error as { name?: string }).name;
        throw new SourceError(
          name === 'AccessDenied'
            ? 'A chave da AWS não tem permissão para listar o bucket (s3:ListBucket).'
            : 'Não deu para ler o bucket no S3 agora.',
        );
      }
      const stored = size.bytes / 2 ** 30;
      const full = stored * (S3_PRICE_PER_GB_MONTH[config.region ?? ''] ?? 0.0405);
      const warnings = ['Só o espaço ocupado. O tráfego das imagens até os clientes não entra.'];
      if (size.truncated) warnings.push('O bucket é maior do que o monitor lê de uma vez.');
      return {
        spentUsd: full * month.elapsed,
        forecastUsd: full,
        lines: [
          { label: `${fmt(size.objects)} arquivos, ${gb(stored)}`, usd: full * month.elapsed },
        ],
        warnings,
      };
    },
  };
}

// --- OpenAI --------------------------------------------------------------------

const OPENAI = {
  model: 'gpt-6-luna',
  inputPerMillion: 0.1,
  outputPerMillion: 0.5,
  transcribePerMinute: 0.0045,
  // O app conta áudios, não minutos: assumimos 30 segundos por áudio.
  minutesPerAudio: 0.5,
};

export function openaiSource(
  config: { configured: boolean; model: string },
  repository: Pick<CostsRepository, 'aiTotals'> = costsRepository,
): CostSource {
  return {
    id: 'openai',
    name: 'Assistente de IA (OpenAI)',
    kind: 'estimated',
    ttlMs: 15 * MINUTE,
    isConfigured: () => config.configured,

    async measure(month) {
      const usage = await repository.aiTotals(usagePeriod(month.now).key);
      const chat =
        (usage.inputTokens / 1e6) * OPENAI.inputPerMillion +
        (usage.outputTokens / 1e6) * OPENAI.outputPerMillion;
      const audio = usage.transcriptions * OPENAI.minutesPerAudio * OPENAI.transcribePerMinute;
      const warnings = ['Calculado pelos tokens que o app registrou.'];
      if (config.model !== OPENAI.model) {
        warnings.push(
          `O preço usado é o do ${OPENAI.model}, mas o modelo ligado é ${config.model}.`,
        );
      }
      return {
        spentUsd: chat + audio,
        forecastUsd: projectUsage(chat + audio, month),
        lines: [
          { label: `${fmt(usage.messages)} mensagens no assistente`, usd: chat },
          { label: `${fmt(usage.transcriptions)} áudios transcritos`, usd: audio },
        ],
        warnings,
      } satisfies Measurement;
    },
  };
}

export function defaultSources(): CostSource[] {
  return [
    neonSource({
      apiKey: env.MONITOR_NEON_API_KEY,
      projectId: env.MONITOR_NEON_PROJECT_ID,
      url: env.MONITOR_NEON_URL,
    }),
    flySource({ token: env.MONITOR_FLY_TOKEN, org: env.MONITOR_FLY_ORG, url: env.MONITOR_FLY_URL }),
    upstashSource({
      email: env.MONITOR_UPSTASH_EMAIL,
      apiKey: env.MONITOR_UPSTASH_API_KEY,
      url: env.MONITOR_UPSTASH_URL,
    }),
    s3Source({
      configured: Boolean(
        env.AWS_REGION && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY && env.S3_BUCKET_NAME,
      ),
      region: env.AWS_REGION,
    }),
    openaiSource({ configured: Boolean(env.OPENAI_API_KEY), model: env.AI_MODEL }),
  ];
}
