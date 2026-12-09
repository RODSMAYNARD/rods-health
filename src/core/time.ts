/** Datas no fuso do aparelho. `setDate`/`setHours` respeitam o horário de verão (um dia pode ter 23 h ou 25 h). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayKey = (now: number = Date.now()) => dayKey(new Date(now));
export const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const addDays = (ms: number, n: number) => { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); };
export const mins = (a: number, b: number) => Math.max(0, (b - a) / 60000);
export const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);
export const r0 = (x: number | undefined) => (x == null || !isFinite(x) ? undefined : Math.round(x));
export const r1 = (x: number | undefined) => (x == null || !isFinite(x) ? undefined : Math.round(x * 10) / 10);
export const pct = (x: number | undefined) => (x == null ? undefined : x <= 1.5 ? x * 100 : x); // HealthKit devolve fração (0,97)

/** Valores de cada dia, na ordem lida. Registro sem valor é ignorado. */
export function valuesByDay<T>(rows: readonly T[], at: (r: T) => string | number | Date, val: (r: T) => number | undefined): Map<string, number[]> {
  const g = new Map<string, number[]>();
  for (const r of rows) {
    const v = val(r);
    if (v == null || !isFinite(v)) continue;
    const k = dayKey(new Date(at(r)));
    const list = g.get(k);
    if (list) list.push(v); else g.set(k, [v]);
  }
  return g;
}

/** Início e fim do dia LOCAL (meia-noite a meia-noite): 23 h ou 25 h na troca do horário de verão. */
export function dayBounds(key: string): [number, number] {
  const [y, m, d] = key.split('-').map(Number);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}
