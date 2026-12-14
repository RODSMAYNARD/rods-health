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

const H = 3600e3;
const localKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * Totais do widget 24 horas pequeno (Rod, 14/12): sono e tempo ativo do dia `sel`, na mesma janela do relógio
 * (00:00 até agora, se for hoje; o dia inteiro, se não). Sono: as noites que tocam o dia (a de hoje à noite pode
 * começar antes da meia-noite). Ativo: só quando há passos por hora (hoje); sem eles, null (o relógio também não mostra).
 */
export function clockTotals(
  days: readonly { date: string; stages?: readonly SleepSeg[] }[],
  today: { date: string; stepsByHour: readonly number[] } | null | undefined,
  sel: string,
  now: number,
): { sleepMin: number; activeMin: number | null } {
  const a = new Date(`${sel}T00:00:00`).getTime();
  const b = localKey(now) === sel ? Math.min(now, a + 24 * H) : a + 24 * H;
  const nights = [sel, localKey(a + 24 * H + H)];
  const segs = days.filter((d) => nights.includes(d.date)).flatMap((d) => d.stages ?? []);
  const hourly = today && today.date === sel ? today.stepsByHour.map((v, h) => ({ t: a + h * H, v })) : null;
  const ov = dayOverview(segs, hourly ?? [], a, b);
  return { sleepMin: ov.sleepMin, activeMin: hourly ? ov.activeMin : null };
}
