import type { MonthWindow } from './costs.types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function monthWindow(now: Date): MonthWindow {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 1));
  return {
    key: `${year}-${String(month + 1).padStart(2, '0')}`,
    start,
    end,
    now,
    elapsed: (now.getTime() - start.getTime()) / (end.getTime() - start.getTime()),
  };
}

// Projeta para o mês inteiro algo que acumula com o uso. Nunca divide por menos de um dia: às 2h da
// manhã do dia 1º, "duas horas de uso × 360" seria um susto sem sentido.
export function projectUsage(soFar: number, month: MonthWindow): number {
  const oneDay = DAY_MS / (month.end.getTime() - month.start.getTime());
  return soFar / Math.max(month.elapsed, oneDay);
}
