import { env } from '../../config/env';
import type {
  CompanyProfile,
  FiscalDocumentModel,
  FiscalEnvironment,
  FiscalRegime,
} from './fiscal.types';

// Cliente da Focus NFe (https://doc.focusnfe.com.br), o emissor que assina o XML e fala com a SEFAZ
// de cada estado. É o único arquivo que conhece a API deles: trocar de emissor é reescrever este.

export interface ProviderDocument {
  status: 'authorized' | 'processing' | 'rejected' | 'denied' | 'cancelled';
  message: string | null;
  sefazStatus: string | null;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  danfePath: string | null;
  xmlPath: string | null;
  cancelXmlPath: string | null;
}

// Por que a chamada falhou, do ponto de vista de quem decide o que fazer a seguir:
//  - unavailable: rede, timeout ou 5xx. NÃO sabemos se o emissor recebeu; consulte antes de repetir.
//  - in_progress: o emissor já conhece essa referência (processando ou já autorizada); consulte.
//  - auth: token recusado ou CNPJ não autorizado; é problema de configuração.
//  - invalid: o emissor ou a SEFAZ recusou o pedido; a mensagem diz o motivo.
export type ProviderErrorKind = 'unavailable' | 'in_progress' | 'auth' | 'invalid';

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface CscCredentials {
  id: string;
  code: string;
}

export interface Numbering {
  series: string;
  nextNumber: number;
}

export interface CompanyRegistration {
  company: CompanyProfile;
  certificate?: { base64: string; password: string };
  cscProduction?: CscCredentials;
  cscHomologation?: CscCredentials;
  numbering?: { nfce?: Numbering; nfe?: Numbering };
}

export interface RegisteredCompany {
  id: number;
  tokenProduction: string;
  tokenHomologation: string;
  certificateExpiresAt: Date | null;
}

export interface InutilizationInput {
  cnpj: string;
  series: string;
  from: number;
  to: number;
  reason: string;
}

export interface FiscalProvider {
  registerCompany(input: CompanyRegistration, companyId: number | null): Promise<RegisteredCompany>;
  emit(
    environment: FiscalEnvironment,
    token: string,
    model: FiscalDocumentModel,
    ref: string,
    payload: Record<string, unknown>,
  ): Promise<ProviderDocument>;
  // null = o emissor não conhece essa referência (o pedido nunca chegou lá).
  find(
    environment: FiscalEnvironment,
    token: string,
    model: FiscalDocumentModel,
    ref: string,
  ): Promise<ProviderDocument | null>;
  cancel(
    environment: FiscalEnvironment,
    token: string,
    model: FiscalDocumentModel,
    ref: string,
    reason: string,
  ): Promise<{ cancelXmlPath: string | null }>;
  correct(
    environment: FiscalEnvironment,
    token: string,
    ref: string,
    text: string,
  ): Promise<{ number: number | null }>;
  invalidateNumbers(
    environment: FiscalEnvironment,
    token: string,
    model: FiscalDocumentModel,
    input: InutilizationInput,
  ): Promise<{ message: string | null }>;
  download(
    environment: FiscalEnvironment,
    token: string,
    path: string,
  ): Promise<{ contentType: string; body: Buffer }>;
}

const CRT: Record<FiscalRegime, number> = {
  simples_nacional: 1,
  simples_excesso: 2,
  regime_normal: 3,
  mei: 4,
};

const STATUS: Record<string, ProviderDocument['status']> = {
  autorizado: 'authorized',
  processando_autorizacao: 'processing',
  erro_autorizacao: 'rejected',
  denegado: 'denied',
  cancelado: 'cancelled',
};

type Json = Record<string, unknown>;

function text(value: unknown): string | null {
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' && value !== '' ? value : null;
}

function errorMessage(body: Json | null): string {
  const details = Array.isArray(body?.erros)
    ? (body.erros as Json[]).map((item) => text(item.mensagem)).filter((item) => item !== null)
    : [];
  const summary = text(body?.mensagem_sefaz) ?? text(body?.mensagem);
  const parts = [...new Set([summary, ...details].filter((part): part is string => !!part))];
  return parts.length > 0 ? parts.join(' — ') : 'O emissor recusou a solicitação.';
}

function toDocument(body: Json): ProviderDocument {
  return {
    // Status que não conhecemos é tratado como "em processamento": a próxima consulta decide.
    status: STATUS[String(body.status)] ?? 'processing',
    message: text(body.mensagem_sefaz) ?? (body.erros ? errorMessage(body) : null),
    sefazStatus: text(body.status_sefaz),
    accessKey: text(body.chave_nfe)?.replace(/^NF[Ee]/, '') ?? null,
    number: text(body.numero),
    series: text(body.serie),
    danfePath: text(body.caminho_danfe),
    xmlPath: text(body.caminho_xml_nota_fiscal),
    cancelXmlPath: text(body.caminho_xml_cancelamento),
  };
}

interface Options {
  masterToken: string;
  urls: Record<FiscalEnvironment, string>;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export function createFocusProvider({
  masterToken,
  urls,
  timeoutMs = 30_000,
  fetchFn = (...args) => fetch(...args),
}: Options): FiscalProvider {
  const base = (environment: FiscalEnvironment) => urls[environment].replace(/\/+$/, '');
  const authorization = (token: string) => `Basic ${Buffer.from(`${token}:`).toString('base64')}`;

  async function send(url: string, token: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchFn(url, {
        ...init,
        headers: {
          Authorization: authorization(token),
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      // Sem repassar o erro original: ele pode carregar a URL e os cabeçalhos com o token.
      throw new ProviderError('unavailable', 'O emissor de notas não respondeu.');
    }
  }

  async function call(
    method: string,
    url: string,
    token: string,
    body?: unknown,
  ): Promise<{ status: number; body: Json | null }> {
    const response = await send(url, token, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    let parsed: Json | null = null;
    try {
      parsed = (await response.json()) as Json;
    } catch {
      // 401 vem em HTML; corpo vazio ou cortado cai aqui também.
    }
    return { status: response.status, body: parsed };
  }

  function fail(status: number, body: Json | null): never {
    const code = text(body?.codigo);
    if (status >= 500 || status === 429 || status === 408) {
      throw new ProviderError('unavailable', 'O emissor de notas está indisponível.');
    }
    if (code === 'already_processed' || code === 'pending_operation') {
      throw new ProviderError('in_progress', errorMessage(body));
    }
    if (status === 401 || status === 403 || code === 'permissao_negada') {
      throw new ProviderError(
        'auth',
        'O emissor não autorizou o acesso para este CNPJ. Confira a configuração fiscal.',
      );
    }
    throw new ProviderError('invalid', errorMessage(body));
  }

  const ok = (status: number) => status >= 200 && status < 300;
  const documentUrl = (environment: FiscalEnvironment, model: FiscalDocumentModel, ref: string) =>
    `${base(environment)}/v2/${model}/${encodeURIComponent(ref)}`;

  return {
    async registerCompany(input, companyId) {
      const { company } = input;
      // A API de empresas só existe em produção, com o token da conta do Revendajá no emissor.
      const root = `${base('producao')}/v2/empresas`;
      const payload: Json = {
        nome: company.legalName,
        nome_fantasia: company.tradeName ?? company.legalName,
        cnpj: company.cnpj,
        inscricao_estadual: company.stateRegistration,
        regime_tributario: CRT[company.regime],
        logradouro: company.street,
        numero: company.number,
        complemento: company.complement ?? '',
        bairro: company.district,
        municipio: company.city,
        uf: company.state,
        cep: company.zipCode,
        habilita_nfe: true,
        habilita_nfce: true,
        // Sem isto o certificado enviado valeria para todas as empresas com o mesmo CNPJ base.
        certificado_especifico: true,
        ...(company.phone ? { telefone: company.phone } : {}),
        ...(company.email ? { email: company.email } : {}),
        ...(input.certificate
          ? {
              arquivo_certificado_base64: input.certificate.base64,
              senha_certificado: input.certificate.password,
            }
          : {}),
        ...(input.cscProduction
          ? {
              csc_nfce_producao: input.cscProduction.code,
              id_token_nfce_producao: input.cscProduction.id,
            }
          : {}),
        ...(input.cscHomologation
          ? {
              csc_nfce_homologacao: input.cscHomologation.code,
              id_token_nfce_homologacao: input.cscHomologation.id,
            }
          : {}),
        ...(input.numbering?.nfce
          ? {
              serie_nfce_producao: input.numbering.nfce.series,
              proximo_numero_nfce_producao: String(input.numbering.nfce.nextNumber),
            }
          : {}),
        ...(input.numbering?.nfe
          ? {
              serie_nfe_producao: input.numbering.nfe.series,
              proximo_numero_nfe_producao: String(input.numbering.nfe.nextNumber),
            }
          : {}),
      };

      let id = companyId;
      if (id === null) {
        // Empresa que já está na conta (ex.: loja apagada e criada de novo) é atualizada em vez de
        // criada. Só chega aqui com certificado, que o emissor confere contra o CNPJ.
        const listed = await call(
          'GET',
          `${root}?cnpj=${encodeURIComponent(company.cnpj)}`,
          masterToken,
        );
        if (!ok(listed.status)) failCompany(listed.status, listed.body);
        const existing = Array.isArray(listed.body) ? (listed.body as Json[])[0] : undefined;
        if (existing && typeof existing.id === 'number') id = existing.id;
      }

      const result =
        id === null
          ? await call('POST', root, masterToken, payload)
          : await call('PUT', `${root}/${id}`, masterToken, payload);
      if (!ok(result.status)) failCompany(result.status, result.body);

      const body = result.body ?? {};
      const production = text(body.token_producao);
      const homologation = text(body.token_homologacao);
      if (typeof body.id !== 'number' || !production || !homologation) {
        throw new ProviderError('unavailable', 'O emissor devolveu um cadastro incompleto.');
      }
      const expires = text(body.certificado_valido_ate);
      return {
        id: body.id,
        tokenProduction: production,
        tokenHomologation: homologation,
        certificateExpiresAt: expires ? new Date(expires) : null,
      };
    },

    async emit(environment, token, model, ref, payload) {
      const url = `${base(environment)}/v2/${model}?ref=${encodeURIComponent(ref)}`;
      const { status, body } = await call('POST', url, token, payload);
      if (!ok(status)) fail(status, body);
      if (!body) throw new ProviderError('unavailable', 'O emissor devolveu uma resposta vazia.');
      return toDocument(body);
    },

    async find(environment, token, model, ref) {
      const { status, body } = await call('GET', documentUrl(environment, model, ref), token);
      if (status === 404) return null;
      if (!ok(status)) fail(status, body);
      if (!body) throw new ProviderError('unavailable', 'O emissor devolveu uma resposta vazia.');
      return toDocument(body);
    },

    async cancel(environment, token, model, ref, reason) {
      const { status, body } = await call('DELETE', documentUrl(environment, model, ref), token, {
        justificativa: reason,
      });
      if (!ok(status)) fail(status, body);
      if (body?.status !== 'cancelado') throw new ProviderError('invalid', errorMessage(body));
      return { cancelXmlPath: text(body.caminho_xml_cancelamento) };
    },

    async correct(environment, token, ref, correction) {
      const url = `${documentUrl(environment, 'nfe', ref)}/carta_correcao`;
      const { status, body } = await call('POST', url, token, { correcao: correction });
      if (!ok(status)) fail(status, body);
      if (body?.status !== 'autorizado') throw new ProviderError('invalid', errorMessage(body));
      return {
        number: typeof body.numero_carta_correcao === 'number' ? body.numero_carta_correcao : null,
      };
    },

    async invalidateNumbers(environment, token, model, input) {
      const url = `${base(environment)}/v2/${model}/inutilizacao`;
      const { status, body } = await call('POST', url, token, {
        cnpj: input.cnpj,
        serie: input.series,
        numero_inicial: input.from,
        numero_final: input.to,
        justificativa: input.reason,
      });
      if (!ok(status)) fail(status, body);
      if (body?.status !== 'autorizado') throw new ProviderError('invalid', errorMessage(body));
      return { message: text(body.mensagem_sefaz) };
    },

    async download(environment, token, path) {
      // O caminho vem de uma resposta do emissor. Só aceitamos caminho dentro do host dele: o token
      // vai no cabeçalho e não pode seguir para outro endereço.
      if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
        throw new ProviderError('invalid', 'Arquivo da nota com endereço inválido.');
      }
      const response = await send(`${base(environment)}${path}`, token, { method: 'GET' });
      if (!response.ok) fail(response.status, null);
      return {
        contentType: response.headers.get('content-type') ?? 'application/octet-stream',
        body: Buffer.from(await response.arrayBuffer()),
      };
    },
  };
}

// Erros do cadastro da empresa: certificado errado, senha errada, CNPJ diferente do certificado.
// Aqui 401/403 é o token da conta do Revendajá, não algo que a loja possa corrigir.
function failCompany(status: number, body: Json | null): never {
  if (status === 400 || status === 422) throw new ProviderError('invalid', errorMessage(body));
  if (status === 401 || status === 403) {
    throw new ProviderError('auth', 'O emissor de notas recusou a credencial do Revendajá.');
  }
  throw new ProviderError('unavailable', 'O emissor de notas está indisponível.');
}

export function isFiscalConfigured(): boolean {
  return Boolean(env.FOCUS_NFE_TOKEN && env.FISCAL_ENCRYPTION_KEY);
}

export const fiscalProvider: FiscalProvider = createFocusProvider({
  masterToken: env.FOCUS_NFE_TOKEN ?? '',
  urls: { producao: env.FOCUS_NFE_URL, homologacao: env.FOCUS_NFE_HOMOLOGATION_URL },
});
