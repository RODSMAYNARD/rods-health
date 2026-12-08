/** Dados do detalhe de um widget: o campo do dia de cada assunto e o resumo do período. Puro. */
import type { DayHealth } from './types';
import { addDays, dayKey } from './time';

type Field = (d: DayHealth) => number | undefined;

export const DAY_FIELD: Record<string, Field> = {
  hrv: (d) => d.hrv, rhr: (d) => d.restingHr, heart: (d) => d.avgHr, spo2: (d) => d.spo2, resp: (d) => d.respRate,
  weight: (d) => d.weightKg, bodyfat: (d) => d.bodyFatPct, vo2: (d) => d.vo2max, steps: (d) => d.steps,
  distance: (d) => d.distanceM, floors: (d) => d.floors, active: (d) => d.exerciseMin, calories: (d) => d.totalKcal, activeCal: (d) => d.activeKcal,
};

/** Número inteiro de um valor já formatado no cartão ("12.345"); "–" = sem dado. */
export function intOf(text: string): number | undefined {
  const digits = text.replace(/\D/g, '');
  return digits ? Number(digits) : undefined;
}

/** Os `n` dias que terminam em `end` (AAAA-MM-DD), do mais antigo ao mais novo. */
export function rangeKeys(end: string, n: number): string[] {
  const last = new Date(`${end}T12:00:00`).getTime();
  return Array.from({ length: n }, (_, i) => dayKey(new Date(addDays(last, i - n + 1))));
}

export function rangeStats(values: readonly (number | null | undefined)[]): { avg: number; min: number; max: number } | null {
  const xs = values.filter((v): v is number => typeof v === 'number' && isFinite(v));
  if (!xs.length) return null;
  return { avg: xs.reduce((s, x) => s + x, 0) / xs.length, min: Math.min(...xs), max: Math.max(...xs) };
}

/** Média da pressão de cada dia do período (`keys`); dia sem medição não ganha número. */
export function bpByDay(readings: readonly { at: number; systolic: number; diastolic: number }[], keys: readonly string[]): { date: string; systolic?: number; diastolic?: number }[] {
  return keys.map((date) => {
    const xs = readings.filter((r) => dayKey(new Date(r.at)) === date);
    if (!xs.length) return { date };
    return { date, systolic: Math.round(xs.reduce((s, r) => s + r.systolic, 0) / xs.length), diastolic: Math.round(xs.reduce((s, r) => s + r.diastolic, 0) / xs.length) };
  });
}
