/** Água anotada pela pessoa (Hidratação): cada anotação guarda a hora, para o gráfico do dia. Puro. */
import { bucketHours } from './night';
import { dayKey } from './time';

/** Por dia (yyyy-mm-dd): [hora em ms, litros]. */
export type WaterLog = Record<string, [number, number][]>;

/**
 * Soma uma anotação. Hoje = hora de agora; dia passado = meio-dia desse dia.
 * Valor negativo (−250 ml) tira das anotações mais recentes, sem deixar nada negativo.
 */
export function logWater(log: WaterLog | undefined, date: string, liters: number, now: number): WaterLog {
  const list = [...(log?.[date] ?? [])].map((e) => [e[0], e[1]] as [number, number]);
  if (liters > 0) {
    const [y, m, d] = date.split('-').map(Number);
    const t = dayKey(new Date(now)) === date ? now : new Date(y, m - 1, d, 12).getTime();
    list.push([t, liters]);
  } else {
    let left = -liters;
    while (left > 1e-9 && list.length) {
      const last = list[list.length - 1];
      const take = Math.min(left, last[1]);
      last[1] = Math.round((last[1] - take) * 1000) / 1000;
      left -= take;
      if (last[1] <= 1e-9) list.pop();
    }
  }
  return { ...log, [date]: list };
}

/** Mililitros por hora (24 posições) entre [s0, s1). */
export function waterHours(entries: readonly [number, number][] | undefined, s0: number, s1: number): number[] {
  return bucketHours((entries ?? []).map(([t, l]) => ({ t, v: l * 1000 })), s0, s1).map((v) => Math.round(v));
}
