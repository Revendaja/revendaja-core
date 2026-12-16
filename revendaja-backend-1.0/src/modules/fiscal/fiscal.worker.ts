import { startPeriodicJob } from '../../shared/jobs';
import { fiscalEmitter } from './fiscal.emitter';
import { isFiscalConfigured } from './fiscal.provider';

const INTERVAL_MS = 30_000;

// Empurra as notas que ficaram na fila: emissão que o emissor ainda está processando (NF-e é
// assíncrona), envio interrompido por queda do servidor e tentativa durante uma SEFAZ fora do ar.
export function startFiscalWorker(): { stop: () => void } {
  if (!isFiscalConfigured()) return { stop: () => undefined };
  return startPeriodicJob({
    name: 'emissão de notas fiscais',
    intervalMs: INTERVAL_MS,
    run: () => fiscalEmitter.processDue(),
  });
}
