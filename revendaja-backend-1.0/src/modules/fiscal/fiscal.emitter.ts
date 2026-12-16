import { env } from '../../config/env';
import { logger } from '../../shared/logger';
import { notificationsService } from '../notifications/notifications.service';
import { decryptSecret } from './fiscal.crypto';
import { buildInvoicePayload } from './fiscal.payload';
import {
  ProviderError,
  fiscalProvider,
  type FiscalProvider,
  type ProviderDocument,
} from './fiscal.provider';
import { fiscalRepository, type FiscalRepository } from './fiscal.repository';
import type { FiscalEnvironment, FiscalInvoice, FiscalSettings } from './fiscal.types';

const MINUTE = 60_000;
const DUE_BATCH_SIZE = 20;

// Devolve o token (em claro) da empresa no ambiente pedido, ou null se a loja não terminou o cadastro.
export function companyToken(
  settings: FiscalSettings,
  environment: FiscalEnvironment,
): string | null {
  const encrypted =
    environment === 'producao' ? settings.tokenProduction : settings.tokenHomologation;
  if (!encrypted || !env.FISCAL_ENCRYPTION_KEY) return null;
  return decryptSecret(encrypted, env.FISCAL_ENCRYPTION_KEY);
}

// Avisa a dona da loja quando uma nota que saía sozinha não saiu.
export type InvoiceFailureNotifier = (invoice: FiscalInvoice) => Promise<void>;

async function notifyOwner(invoice: FiscalInvoice): Promise<void> {
  if (!invoice.storeId) return;
  const owner = await fiscalRepository.findOwnerId(invoice.storeId);
  if (!owner) return;
  await notificationsService.notifyUser(owner, {
    type: 'SYSTEM',
    title: `A nota fiscal da venda #${invoice.saleNumber} não saiu`,
    message: invoice.message ?? 'Abra a venda para ver o motivo.',
    data: { action: 'OPEN_FISCAL', saleId: invoice.saleId },
  });
}

// Espera entre uma consulta e outra enquanto o emissor não responde: curta no começo, longa depois.
function retryDelayMs(invoice: FiscalInvoice, now: Date): number {
  const age = now.getTime() - invoice.createdAt.getTime();
  if (age < 5 * MINUTE) return MINUTE / 2;
  if (age < 60 * MINUTE) return 5 * MINUTE;
  return 30 * MINUTE;
}

export class FiscalEmitter {
  constructor(
    private readonly repository: FiscalRepository = fiscalRepository,
    private readonly provider: FiscalProvider = fiscalProvider,
    private readonly notify: InvoiceFailureNotifier = notifyOwner,
    private readonly now: () => Date = () => new Date(),
    private readonly tokenFor: typeof companyToken = companyToken,
  ) {}

  // Leva uma nota da fila até onde der: envia ao emissor, ou consulta o resultado de um envio
  // anterior. Seguro de chamar a qualquer hora e de várias instâncias: quem não pega a trava sai.
  async process(invoiceId: string): Promise<void> {
    let invoice: FiscalInvoice | null = null;
    try {
      invoice = await this.repository.claim(invoiceId, this.now());
      if (!invoice) return;
      await this.step(invoice);
    } catch (error) {
      logger.error({ err: error, invoiceId }, 'Falha ao processar a nota fiscal');
      if (!invoice) return;
      // Erro inesperado (banco, bug): solta a trava e tenta de novo mais tarde, sem mudar o status.
      await this.repository
        .update(invoice.id, { nextCheckAt: this.later(retryDelayMs(invoice, this.now())) })
        .catch((releaseError: unknown) =>
          logger.error({ err: releaseError, invoiceId }, 'Falha ao soltar a trava da nota fiscal'),
        );
    }
  }

  async processDue(): Promise<void> {
    const ids = await this.repository.findDueIds(this.now(), DUE_BATCH_SIZE);
    for (const id of ids) await this.process(id);
  }

  private async step(invoice: FiscalInvoice): Promise<void> {
    const settings = invoice.storeId ? await this.repository.getSettings(invoice.storeId) : null;
    const token = settings ? this.tokenFor(settings, invoice.environment) : null;
    if (!invoice.storeId || !settings || !token) {
      const message = 'Conclua a configuração fiscal da loja.';
      if (invoice.ref) await this.hold(invoice, message);
      else await this.fail(invoice, 'action_required', message);
      return;
    }

    // Já houve um envio com esta referência: primeiro descobre o que aconteceu com ele. Qualquer
    // falha nessa consulta (inclusive token recusado) mantém a nota presa à venda.
    if (invoice.ref) {
      let known: ProviderDocument | null;
      try {
        known = await this.provider.find(invoice.environment, token, invoice.model, invoice.ref);
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        await this.hold(
          invoice,
          error.kind === 'unavailable'
            ? 'O emissor ou a SEFAZ não respondeu. Vamos tentar de novo sozinhos.'
            : `Ainda não conseguimos confirmar se esta nota saiu. ${error.message}`,
        );
        return;
      }
      if (known) {
        await this.apply(invoice, token, known);
        return;
      }
    }

    try {
      const sale = invoice.saleId
        ? await this.repository.loadSale(invoice.storeId, invoice.saleId)
        : null;
      if (!sale || sale.status === 'cancelled') {
        await this.fail(
          invoice,
          'rejected',
          'A venda foi cancelada ou apagada antes de a nota sair.',
        );
        return;
      }

      const productIds = sale.items.flatMap((item) =>
        [item.storeProductId, ...item.components.map((c) => c.storeProductId)].filter(
          (id): id is string => id !== null,
        ),
      );
      const [products, profiles] = await Promise.all([
        this.repository.loadProductFiscalData(invoice.storeId, productIds),
        this.repository.listProfiles(invoice.storeId),
      ]);

      const built = buildInvoicePayload({
        settings,
        sale,
        products,
        profiles,
        model: invoice.model,
        environment: invoice.environment,
        recipient: invoice.recipient,
        now: this.now(),
      });
      if (!built.ok) {
        await this.fail(invoice, 'action_required', built.problems.join('\n'));
        return;
      }

      const ref = invoice.ref ?? `revendaja-${invoice.id}-${invoice.attempt}`;
      await this.repository.markSending(invoice.id, ref);
      const result = await this.provider.emit(
        invoice.environment,
        token,
        invoice.model,
        ref,
        built.payload,
      );
      await this.apply(invoice, token, result);
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      switch (error.kind) {
        case 'unavailable':
          await this.repository.update(invoice.id, {
            message: 'O emissor ou a SEFAZ não respondeu. Vamos tentar de novo sozinhos.',
            nextCheckAt: this.later(retryDelayMs(invoice, this.now())),
          });
          return;
        case 'in_progress':
          await this.repository.update(invoice.id, { nextCheckAt: this.later(MINUTE / 4) });
          return;
        case 'auth':
          await this.fail(invoice, 'action_required', error.message);
          return;
        case 'invalid':
          await this.fail(invoice, 'rejected', error.message);
      }
    }
  }

  // A nota já foi enviada e o resultado é desconhecido: fica em `processing`, ocupando a venda, até
  // uma consulta responder. Liberar aqui permitiria emitir uma segunda nota para a mesma venda.
  private async hold(invoice: FiscalInvoice, message: string): Promise<void> {
    await this.repository.update(invoice.id, {
      message,
      nextCheckAt: this.later(retryDelayMs(invoice, this.now())),
    });
  }

  private async apply(
    invoice: FiscalInvoice,
    token: string,
    document: ProviderDocument,
  ): Promise<void> {
    switch (document.status) {
      case 'processing':
        await this.repository.update(invoice.id, {
          status: 'processing',
          nextCheckAt: this.later(MINUTE / 4),
        });
        return;
      case 'authorized': {
        const xml = document.xmlPath
          ? await this.downloadText(invoice.environment, token, document.xmlPath)
          : null;
        await this.repository.update(invoice.id, {
          status: 'authorized',
          message: null,
          sefazStatus: document.sefazStatus,
          accessKey: document.accessKey,
          number: document.number,
          series: document.series,
          danfePath: document.danfePath,
          xmlPath: document.xmlPath,
          ...(xml ? { xml } : {}),
          authorizedAt: this.now(),
          nextCheckAt: null,
        });
        return;
      }
      case 'cancelled':
        await this.repository.update(invoice.id, {
          status: 'cancelled',
          cancelledAt: this.now(),
          nextCheckAt: null,
        });
        return;
      case 'denied':
      case 'rejected':
        await this.fail(
          invoice,
          document.status,
          document.message ?? 'A SEFAZ recusou a nota.',
          document.sefazStatus,
        );
    }
  }

  private async fail(
    invoice: FiscalInvoice,
    status: 'action_required' | 'rejected' | 'denied',
    message: string,
    sefazStatus: string | null = null,
  ): Promise<void> {
    const updated = await this.repository.update(invoice.id, {
      status,
      message,
      sefazStatus,
      nextCheckAt: null,
    });
    if (!invoice.automatic) return;
    try {
      await this.notify(updated);
    } catch (error) {
      logger.error({ err: error, invoiceId: invoice.id }, 'Falha ao avisar sobre a nota fiscal');
    }
  }

  // O XML é guardado por nós também, mas uma falha no download não desfaz uma nota autorizada: ele
  // é buscado de novo quando a loja pedir o arquivo.
  private async downloadText(
    environment: FiscalEnvironment,
    token: string,
    path: string,
  ): Promise<string | null> {
    try {
      return (await this.provider.download(environment, token, path)).body.toString('utf8');
    } catch (error) {
      logger.warn({ err: error }, 'Nota autorizada, mas o XML não pôde ser baixado agora');
      return null;
    }
  }

  private later(ms: number): Date {
    return new Date(this.now().getTime() + ms);
  }
}

export const fiscalEmitter = new FiscalEmitter();
