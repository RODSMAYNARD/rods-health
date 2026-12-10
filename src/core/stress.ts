/** Estresse ao longo do dia (leituras do relógio a cada 30 min, 0 = sem leitura). Puro. */
import { dayKey } from './time';

export type StressDay = { date: string; values: number[] };

export const SLOT_MIN = 30;
/** Mesmos limites que o Gadgetbridge usa para esta família de pulseira. "Alto" em vermelho claro (o vinho do Gadgetbridge some no tema escuro: contraste 1,7). */
export const STRESS_STATES = [
  { label: 'Relaxed', min: 1, color: '#42A5F5' },
  { label: 'Mild', min: 30, color: '#4CAF33' },
  { label: 'Moderate stress', min: 60, color: '#FFA726' },
  { label: 'High', min: 80, color: '#FF453A' },
] as const;
export const UNKNOWN_COLOR = '#5A585C';

/** 0 a 3 (índice em `STRESS_STATES`) ou undefined sem leitura. */
export const stateOf = (v: number): number | undefined => (v < 1 ? undefined : v < 30 ? 0 : v < 60 ? 1 : v < 80 ? 2 : 3);

export const slotTime = (slot: number) => `${String(Math.floor(slot / 2)).padStart(2, '0')}:${slot % 2 ? '30' : '00'}`;

export const fmtMinutes = (m: number) => (m <= 0 ? '-' : m < 60 ? `${m}min` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}min` : `${m / 60}h`);

/** Um dia, uma semana ou um mês para trás ou para frente, sem passar de `today`. Fim de mês não estoura (31/03 → 28/02). */
export function shiftDay(key: string, unit: 'd' | 'w' | 'm', dir: 1 | -1, today: string): string {
  const d = new Date(`${key}T12:00:00`);
  if (unit === 'm') {
    const target = new Date(d.getFullYear(), d.getMonth() + dir, 1, 12);
    target.setDate(Math.min(d.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
    d.setTime(target.getTime());
  } else d.setDate(d.getDate() + dir * (unit === 'w' ? 7 : 1));
  const next = dayKey(d);
  return next > today ? today : next;
}

const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : undefined);

export function stressSummary(values: readonly number[]) {
  const minutes = [0, 0, 0, 0];
  const read: number[] = [];
  let last: { slot: number; value: number } | undefined;
  values.forEach((v, slot) => {
    const s = stateOf(v);
    if (s == null) return;
    minutes[s] += SLOT_MIN;
    read.push(v);
    last = { slot, value: v };
  });
  return { minutes, avg: mean(read), last, count: read.length };
}

/** Número do cartão conforme o ajuste "Valor" do widget (padrão: a última leitura). */
export function stressValue(values: readonly number[], option: string | undefined): number | undefined {
  const s = stressSummary(values);
  if (!s.last) return undefined;
  if (option === 'Daily average') return s.avg;
  const min = Number(/(\d+) minutes/.exec(option ?? '')?.[1] ?? 0);
  if (!min) return s.last.value;
  const slots = Math.max(1, Math.round(min / SLOT_MIN));
  return mean(values.slice(Math.max(0, s.last.slot - slots + 1), s.last.slot + 1).filter((v) => v > 0));
}

/** Semana ou mês: cada dia de `keys` com seu resumo e a média de minutos por dia que teve leitura. */
export function rangeSummary(days: readonly StressDay[], keys: readonly string[]) {
  const by = new Map(days.map((d) => [d.date, d.values] as const));
  const rows = keys.map((date) => ({ date, ...stressSummary(by.get(date) ?? []) }));
  const used = rows.filter((r) => r.count > 0).length;
  const minutes = [0, 1, 2, 3].map((i) => (used ? Math.round(rows.reduce((s, r) => s + r.minutes[i], 0) / used) : 0));
  return { days: rows, minutes };
}

/** Nível do dia no exemplo: passa pelos 4 estados (Relaxado, Suave, Moderado, Alto) para ver todas as cores. */
const base = (k: number) => [22, 42, 50, 66, 38, 86, 18, 55, 72, 45, 30, 90][(k * 7) % 12];

/** Dados de exemplo (só aparecem com a faixa MOCK): `n` dias até hoje; hoje vai só até a hora atual. */
export function sampleStress(now = Date.now(), n = 180): StressDay[] {
  const t = new Date(now);
  return Array.from({ length: n }, (_, k) => {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() - k, 12);
    const lastSlot = k === 0 ? t.getHours() * 2 + (t.getMinutes() >= 30 ? 1 : 0) : 47;
    const values = Array.from({ length: 48 }, (_, i) => (i > lastSlot || (i * 7 + k) % 17 === 0 ? 0 : Math.max(1, Math.min(100, Math.round(base(k) + 12 * Math.sin((i + k * 3) / 2.1) + ((i * 13 + k * 5) % 11) - 5)))));
    return { date: dayKey(d), values };
  });
}
