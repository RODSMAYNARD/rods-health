/**
 * O que fazer com o que foi lido da origem. Cada grupo é independente:
 * - 'ok' (mesmo vazio): o período lido é SUBSTITUÍDO (o que foi apagado na origem some);
 * - 'denied' (sem permissão): o guardado não é apagado (o que passou de 180 dias não voltaria), mas some da tela (`visibleDays`);
 * - 'error' (falha passageira, aparelho bloqueado): nada muda.
 */
import type { DayHealth, Group, HealthSource, HrPoint, Intraday, Saved } from './types';
import { addDays, dayKey } from './time';

export type Outcome<T> = { status: 'ok'; value: T } | { status: 'denied' } | { status: 'error' };
export type GroupRead =
  | { group: Group; status: 'ok'; from: string; to: string; days: DayHealth[] } // from/to = dias cobertos por inteiro
  | { group: Group; status: 'denied' | 'error' };
export type TodayRead = { date: string; hr: Outcome<HrPoint[]>; steps: Outcome<number[]> };
export type FetchResult = { reads: GroupRead[]; today: TodayRead; sources?: HealthSource[]; sourcesComplete?: boolean };

export const HISTORY_DAYS = 180;
export const RECENT_DAYS = 30;
export const KEEP_DAYS = 365;
export const STAGE_NIGHTS = 7;
/** Versão do cálculo: abaixo disso o histórico é relido uma vez. */
export const DATA_VERSION = 2;
/** Depois disso, um tipo que sempre falha deixa de forçar a releitura do histórico. */
const MAX_FULL_TRIES = 3;

export const GROUP_FIELDS: Record<Group, readonly Exclude<keyof DayHealth, 'date'>[]> = {
  sleep: ['sleepMin', 'deepMin', 'remMin', 'lightMin', 'awakeMin', 'bedtime', 'wakeTime', 'stages'],
  restingHr: ['restingHr'], hrv: ['hrv'], spo2: ['spo2'], respRate: ['respRate'], vo2max: ['vo2max'], weight: ['weightKg'], bodyFat: ['bodyFatPct'],
  hrDay: ['avgHr', 'minHr', 'maxHr'], steps: ['steps'], activeKcal: ['activeKcal'], totalKcal: ['totalKcal'], distance: ['distanceM'],
  floors: ['floors'], exercise: ['exerciseMin'],
};
/** Permissão do Health Connect de cada grupo. */
export const GROUP_HC_TYPE: Record<Group, string> = {
  sleep: 'SleepSession', restingHr: 'RestingHeartRate', hrv: 'HeartRateVariabilityRmssd', spo2: 'OxygenSaturation', respRate: 'RespiratoryRate',
  vo2max: 'Vo2Max', weight: 'Weight', bodyFat: 'BodyFat', hrDay: 'HeartRate', steps: 'Steps', activeKcal: 'ActiveCaloriesBurned',
  totalKcal: 'TotalCaloriesBurned', distance: 'Distance', floors: 'FloorsClimbed', exercise: 'ExerciseSession',
};

/** Faz uma leitura sem deixar falha virar "vazio". `granted` = null quando o sistema não informa (iPhone). */
export async function runRead<T>(granted: ReadonlySet<string> | null, hcType: string | null, f: () => Promise<T>): Promise<Outcome<T>> {
  if (granted && hcType && !granted.has(hcType)) return { status: 'denied' };
  try { return { status: 'ok', value: await f() }; } catch { return { status: 'error' }; }
}

/** Todas as páginas. Bater no limite é erro: uma leitura cortada apagaria dias que existem. */
export async function readAllPages<T>(page: (token?: string) => Promise<{ records: T[]; pageToken?: string }>, maxPages = 500): Promise<T[]> {
  const out: T[] = [];
  let token: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const r = await page(token);
    for (const x of r.records) out.push(x);
    token = r.pageToken;
    if (!token) return out;
  }
  throw new Error('Health: too many pages');
}

export function applyReads(old: readonly DayHealth[], reads: readonly GroupRead[], endMs: number): DayHealth[] {
  const map = new Map<string, DayHealth>(old.map((d) => [d.date, { ...d }]));
  for (const r of reads) {
    if (r.status !== 'ok') continue;
    const fields = GROUP_FIELDS[r.group];
    for (const d of map.values()) {
      if (d.date < r.from || d.date > r.to) continue;
      for (const f of fields) delete d[f];
    }
    for (const fresh of r.days) {
      if (fresh.date < r.from || fresh.date > r.to) continue;
      const d: any = map.get(fresh.date) ?? { date: fresh.date };
      for (const f of fields) if (fresh[f] !== undefined) d[f] = fresh[f];
      map.set(fresh.date, d);
    }
  }
  const stageFrom = dayKey(new Date(addDays(endMs, -STAGE_NIGHTS)));
  const keepFrom = dayKey(new Date(addDays(endMs, -KEEP_DAYS)));
  const out: DayHealth[] = [];
  for (const d of map.values()) {
    if (d.stages && d.date < stageFrom) delete d.stages; // estágios (pesados) só das últimas noites
    if (d.date >= keepFrom && Object.keys(d).length > 1) out.push(d);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** O que as telas mostram: sem os campos dos grupos sem permissão (nada de valor congelado). */
export function visibleDays(days: DayHealth[], denied: readonly Group[] | undefined): DayHealth[] {
  if (!denied?.length) return days;
  const fields = denied.flatMap((g) => GROUP_FIELDS[g]);
  const out: DayHealth[] = [];
  for (const day of days) {
    const d = { ...day };
    for (const f of fields) delete d[f];
    if (Object.keys(d).length > 1) out.push(d);
  }
  return out;
}

export function mergeToday(prev: Intraday | null, t: TodayRead): Intraday {
  const same = prev?.date === t.date ? prev : null;
  const pick = <T>(o: Outcome<T>, kept: T | undefined, empty: T): T => (o.status === 'ok' ? o.value : o.status === 'error' ? kept ?? empty : empty);
  return { date: t.date, hr: pick(t.hr, same?.hr, []), stepsByHour: pick(t.steps, same?.stepsByHour, new Array<number>(24).fill(0)) };
}

/** Quantos dias anteriores guardam o detalhe hora a hora. */
export const PAST_DAYS = 7;
/** Quando o dia vira, o detalhe do dia que acabou vai para `pastDays` (o mais novo primeiro, sem repetir data, até `PAST_DAYS`). */
export function rollPast(past: readonly Intraday[] | undefined, prev: Intraday | null, nextDate: string): Intraday[] | undefined {
  if (!prev || prev.date === nextDate) return past ? [...past] : undefined;
  const has = prev.hr.length > 0 || prev.stepsByHour.some((v) => v > 0);
  const rest = (past ?? []).filter((x) => x.date !== prev.date && x.date < nextDate);
  return (has ? [prev, ...rest] : rest).sort((a, b) => b.date.localeCompare(a.date)).slice(0, PAST_DAYS);
}

const hasErrors = (r: FetchResult) => r.reads.some((x) => x.status === 'error') || r.today.hr.status === 'error' || r.today.steps.status === 'error';
export const hasUsableData = (r: FetchResult) => r.reads.some((x) => x.status === 'ok' && x.days.length > 0);

/**
 * Android: a biblioteca não informa se há permissão de histórico (sem ela, o que é mais antigo vem vazio).
 * Antes de `safeFrom` (últimos 29 dias) só vale como coberto a partir do dia em que a origem devolveu algo.
 */
export function coverFrom(from: string, safeFrom: string, days: readonly DayHealth[]): string {
  if (from >= safeFrom) return from;
  const first = days.reduce((m, d) => (d.date < m ? d.date : m), safeFrom);
  return first > from ? first : from;
}

/** `want` = dias pedidos na leitura. */
export function commitSync(prev: Saved, r: FetchResult, ctx: { endMs: number; want: number }): Partial<Saved> {
  const clean = !hasErrors(r);
  const full = ctx.want >= HISTORY_DAYS;
  const usable = full && hasUsableData(r);
  const tries = usable && !clean ? (prev.fullTries ?? 0) + 1 : prev.fullTries ?? 0;
  const done = usable && (clean || tries >= MAX_FULL_TRIES);
  return {
    days: applyReads(prev.days, r.reads, ctx.endMs),
    today: mergeToday(prev.today, r.today),
    pastDays: rollPast(prev.pastDays, prev.today, r.today.date),
    sources: r.sources && r.sourcesComplete ? r.sources : prev.sources,
    denied: r.reads.filter((x) => x.status === 'denied').map((x) => x.group),
    attemptAt: ctx.endMs,
    syncedAt: clean ? ctx.endMs : prev.syncedAt,
    backfilledAt: done ? ctx.endMs : prev.backfilledAt ?? null,
    dataVersion: done || (clean && full) ? DATA_VERSION : prev.dataVersion,
    fullTries: done ? 0 : tries,
  };
}
