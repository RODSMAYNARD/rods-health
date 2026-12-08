/**
 * Batimentos em grande volume (1 por segundo = 86 mil por dia): uma passada só, com somas em vez de listas.
 * Nada de `Math.max(...lista)` nem `[...lista, x]` aqui (estoura a pilha / fica quadrático).
 */
import type { HrPoint, WorkoutHr } from './types';

export type EachSample = (emit: (t: number, bpm: number) => void) => void;
export const eachPoint = (ps: readonly HrPoint[]): EachSample => (emit) => { for (const p of ps) emit(p.t, p.bpm); };
/** Registros `HeartRate` do Health Connect (cada um com várias amostras), sem montar a lista inteira. */
export const eachHcHrSample = (rows: readonly any[]): EachSample => (emit) => {
  for (const r of rows) for (const s of r.samples ?? []) emit(new Date(s.time).getTime(), s.beatsPerMinute);
};
/** Fora disso é leitura de sensor sem sinal (0, 255). */
const validBpm = (bpm: number) => bpm > 25 && bpm < 250;

/** Junta os batimentos em médias de `stepMin` minutos (gráfico leve). */
export function downsample(each: EachSample, stepMin = 5, fromMs = -Infinity): HrPoint[] {
  const step = stepMin * 60000;
  const g = new Map<number, { sum: number; n: number }>();
  each((t, bpm) => {
    if (!(t >= fromMs) || !validBpm(bpm)) return;
    const k = Math.floor(t / step);
    const b = g.get(k);
    if (b) { b.sum += bpm; b.n++; } else g.set(k, { sum: bpm, n: 1 });
  });
  return [...g.entries()].sort((a, b) => a[0] - b[0]).map(([k, b]) => ({ t: k * step, bpm: Math.round(b.sum / b.n) }));
}

/** Batimentos de um treino: média/mín/máx das amostras originais; pontos do gráfico limitados a `maxPoints`. */
export function summarizeWorkoutHr(points: readonly HrPoint[], startMs: number, endMs: number, maxPoints = 1000): WorkoutHr | null {
  const ps: HrPoint[] = [];
  let sum = 0, min = Infinity, max = -Infinity;
  for (const p of points) {
    if (p.t < startMs || p.t > endMs || !validBpm(p.bpm)) continue;
    ps.push(p);
    sum += p.bpm;
    if (p.bpm < min) min = p.bpm;
    if (p.bpm > max) max = p.bpm;
  }
  if (!ps.length) return null;
  ps.sort((a, b) => a.t - b.t);
  let out = ps;
  if (ps.length > maxPoints) {
    const size = Math.ceil(ps.length / maxPoints);
    out = [];
    for (let i = 0; i < ps.length; i += size) {
      const chunk = ps.slice(i, i + size);
      out.push({ t: chunk[0].t, bpm: Math.round(chunk.reduce((s, p) => s + p.bpm, 0) / chunk.length) });
    }
  }
  return { avg: Math.round(sum / ps.length), max, min, points: out };
}
