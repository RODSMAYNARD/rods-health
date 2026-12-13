/** Histórico das medições de pressão feitas pelo app (o app guarda; o módulo só tem as regras). */
import type { BloodPressure } from './types';

export interface BloodPressureReading extends BloodPressure {
  /** Quando foi medida (ms desde 1970). */
  at: number;
}

/** Intervalo mínimo entre duas medições automáticas. */
export const AUTO_MEASURE_AFTER_MS = 10 * 60 * 1000;

/** Junta uma medição ao histórico: mais nova primeiro, sem repetir o mesmo instante, com limite de tamanho. */
export function addReading(list: BloodPressureReading[], reading: BloodPressureReading, max = 100): BloodPressureReading[] {
  return [reading, ...list.filter((r) => r.at !== reading.at)].sort((a, b) => b.at - a.at).slice(0, max);
}

/** Medir sozinho só quando a última medição já é antiga. */
export function shouldAutoMeasure(list: BloodPressureReading[], now: number, afterMs = AUTO_MEASURE_AFTER_MS): boolean {
  return !list.length || Math.abs(now - list[0].at) >= afterMs;
}

/** Estresse de um dia: um valor a cada 30 min desde 00:00 (0 = sem leitura). */
export interface StressDay {
  /** AAAA-MM-DD no horário do aparelho */
  date: string;
  values: number[];
}

/**
 * Guarda a leitura de hoje (`readAt` = quando foi lida). A pulseira só entrega o dia corrente, então o app acumula:
 * leituras novas completam as antigas, horários que ainda não chegaram são descartados e dia vazio não entra.
 */
export function mergeStressDay(list: StressDay[], readAt: number, values: number[], max = 190): StressDay[] {
  const d = new Date(readAt);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nowSlot = d.getHours() * 2 + (d.getMinutes() >= 30 ? 1 : 0);
  const old = list.find((x) => x.date === date)?.values;
  const merged = Array.from({ length: 48 }, (_, i) => (i <= nowSlot && values[i]) || old?.[i] || 0);
  if (!merged.some((v) => v > 0)) return list;
  return [{ date, values: merged }, ...list.filter((x) => x.date !== date)].sort((a, b) => b.date.localeCompare(a.date)).slice(0, max);
}
