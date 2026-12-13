/** Contas do card "24 horas" aberto: quanto da janela foi sono, atividade e tempo parado. Puro (testado). */
import type { SleepSeg } from './types';

/** Passos por minuto de quem anda num ritmo normal: os passos de uma hora viram minutos ativos (no máximo 60). */
export const STEPS_PER_ACTIVE_MIN = 100;

export interface DayOverview { totalMin: number; sleepMin: number; activeMin: number; stillMin: number }

export function dayOverview(segs: readonly SleepSeg[], stepsByHour: readonly { t: number; v: number }[], a: number, b: number): DayOverview {
  const totalMin = Math.max(1, (b - a) / 60000);
  let sleepMin = 0;
  for (const s of segs) {
    if (s.s === 'awake') continue;
    const x0 = Math.max(a, s.a), x1 = Math.min(b, s.b);
    if (x1 > x0) sleepMin += (x1 - x0) / 60000;
  }
  let activeMin = 0;
  for (const p of stepsByHour) {
    // parte da hora que cai dentro da janela (a 1ª e a última hora podem estar cortadas)
    const inside = (Math.min(b, p.t + 3600e3) - Math.max(a, p.t)) / 3600e3;
    if (inside > 0 && p.v > 0) activeMin += Math.min(60, p.v / STEPS_PER_ACTIVE_MIN) * inside;
  }
  sleepMin = Math.round(Math.min(sleepMin, totalMin));
  activeMin = Math.round(Math.min(activeMin, totalMin - sleepMin));
  return { totalMin: Math.round(totalMin), sleepMin, activeMin, stillMin: Math.max(0, Math.round(totalMin) - sleepMin - activeMin) };
}
