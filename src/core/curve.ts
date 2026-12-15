/** Curva de um dia nos cards: cada ponto na hora em que foi lido (0 = meia-noite, 1 = a meia-noite seguinte). */
import { dayBounds } from './time';
import { GAP } from './gaps';

/** `at` = posição de cada valor no dia; `cuts` = índices onde a linha recomeça (ficou um intervalo sem leitura). */
export type DayCurve = { data: number[]; at: number[]; cuts: number[] };

/** Sem leitura por mais que `gap` (padrão: a FC, core/gaps), a linha quebra em vez de inventar o meio. */
export function dayCurve(points: readonly { t: number; v: number }[] | null | undefined, day: string, now: number, gap: number = GAP.hr): DayCurve | undefined {
  const [a, b] = dayBounds(day);
  const ps = (points ?? []).filter((p) => p.t >= a && p.t < b && p.t <= now).sort((x, y) => x.t - y.t);
  if (ps.length < 2) return undefined;
  return { data: ps.map((p) => p.v), at: ps.map((p) => (p.t - a) / (b - a)), cuts: ps.flatMap((p, i) => (i && p.t - ps[i - 1].t > gap ? [i] : [])) };
}

/** Acumulado hora a hora (passos): para na hora atual; dia passado vai até o fim. */
export function hoursCurve(hours: readonly number[] | null | undefined, day: string, now: number): DayCurve | undefined {
  const [a, b] = dayBounds(day);
  if (!hours?.some((v) => v > 0) || now <= a) return undefined;
  const data = [0], at = [0];
  let total = 0;
  for (let h = 0; h < hours.length; h++) {
    const from = a + h * 3600000;
    if (from >= Math.min(now, b)) break;
    total += hours[h];
    data.push(total);
    at.push((Math.min(from + 3600000, now, b) - a) / (b - a));
  }
  return { data, at, cuts: [] };
}
