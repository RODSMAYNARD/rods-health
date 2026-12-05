/**
 * Catálogo de widgets da Saúde: para cada métrica, monta o `WSpec` do dia escolhido a partir dos dados do aparelho.
 * Sem dado = valor "–" e faixa vazia (nunca 0 inventado). Estresse, prontidão, carga de treino e PAI são indicadores NOSSOS (não médicos).
 */
import { fmtSleep, readiness, sleepScore, type DayHealth, type Goals, type Intraday } from './health';
import { MC } from './kit';
import { locale, tr, weekdayShort } from './host';
import type { Series, WSpec, Zone } from './widgets';
import type { Href } from 'expo-router';

export type Ctx = { days: DayHealth[]; today: Intraday | null; goals: Goals; sel: string; isToday: boolean; units: { weight: 'kg' | 'lbs'; distance: 'km' | 'mi' }; toDist: (m: number) => number; toWeight: (kg: number) => number };
export type MetricDef = { short?: string; id: string; label: string; icon: WSpec['icon']; color: string; to: Href; build: (c: Ctx) => WSpec; special?: 'goals' | 'day24'; variants?: number };

const n = (v: number | undefined | null, d = 0) => (v == null || !isFinite(v) ? '–' : v.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d }));
const num = (x: unknown): x is number => typeof x === 'number' && isFinite(x);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);
const dkey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shortD = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
const G = { green: '#22C55E', lime: '#A3D35C', amber: '#F59E0B', orange: '#F97316', red: '#EF4444', blue: '#38BDF8', purple: '#A855F7', deepRed: '#B91C1C' };
const ZRYG: Zone[] = [{ to: 0.25, color: G.red }, { to: 0.5, color: G.amber }, { to: 0.75, color: G.lime }, { to: 1, color: G.green }];
const ZSTRESS: Zone[] = [{ to: 0.25, color: G.blue }, { to: 0.5, color: G.green }, { to: 0.75, color: G.amber }, { to: 1, color: G.deepRed }];

function helpers(c: Ctx) {
  const byDate = new Map(c.days.map((d) => [d.date, d]));
  const day = byDate.get(c.sel);
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(`${c.sel}T12:00:00`); d.setDate(d.getDate() - (6 - i)); return d; });
  const wl = week.map((d) => weekdayShort(d).charAt(0));
  const w7 = (f: (d: DayHealth) => number | undefined) => week.map((d) => { const x = byDate.get(dkey(d)); return x ? f(x) : undefined; });
  const upto = c.days.filter((d) => d.date <= c.sel);
  const l30 = (f: (d: DayHealth) => number | undefined) => upto.slice(-30).map(f).filter(num);
  const span = (): string[] => { const a = upto.slice(-30); return a.length ? [shortD(a[0].date), shortD(a[a.length - 1].date)] : []; };
  const usual = (f: (d: DayHealth) => number | undefined) => {
    const prior = upto.filter((d) => d.date < c.sel).slice(-14).map(f).filter(num);
    const cur = day ? f(day) : undefined;
    const base = mean(prior);
    return cur != null && base != null && prior.length >= 3 ? { cur, base } : null;
  };
  const stat = (f: (d: DayHealth) => number | undefined, tol: number, abs?: boolean) => {
    const u = usual(f);
    if (!u) return {};
    const dev = abs ? tol : u.base * tol;
    const ok = Math.abs(u.cur - u.base) <= dev;
    return {
      frac: (u.cur - (u.base - 2 * dev)) / (4 * dev),
      zones: [{ to: 0.25, color: G.amber }, { to: 0.75, color: G.green }, { to: 1, color: G.amber }] as Zone[],
      status: { text: tr(ok ? 'In your usual range' : u.cur > u.base ? 'Above your usual' : 'Below your usual'), color: ok ? G.green : G.amber },
      band: [u.base - dev, u.base + dev] as [number, number],
    };
  };
  const delta30 = (f: (d: DayHealth) => number | undefined, d = 1) => {
    const v = l30(f);
    if (v.length < 2) return undefined;
    const x = v[v.length - 1] - v[0];
    return `${x > 0 ? '+' : x < 0 ? '−' : ''}${n(Math.abs(x), d)}`;
  };
  return { byDate, day, week, wl, w7, upto, l30, span, usual, stat, delta30 };
}

const stressOf = (days: DayHealth[], d: DayHealth) => {
  const prior = days.filter((x) => x.date < d.date).slice(-14);
  const hs = prior.map((x) => x.hrv).filter(num), rs = prior.map((x) => x.restingHr).filter(num);
  const hb = mean(hs), rb = mean(rs);
  if (d.hrv == null || hb == null || hs.length < 3) return undefined;
  const rDev = d.restingHr != null && rb ? (d.restingHr - rb) / rb : 0;
  return Math.round(Math.max(0, Math.min(100, 35 + 120 * ((hb - d.hrv) / hb) + 150 * rDev)));
};
const stressName = (v: number) => (v < 25 ? 'Relaxed' : v < 50 ? 'Balanced' : v < 75 ? 'Moderate stress' : 'High stress');
const stressCol = (v: number) => (v < 25 ? G.blue : v < 50 ? G.green : v < 75 ? G.amber : G.deepRed);

const goalSpec = (cur: number | undefined, goal: number, fmt: (v: number) => string, unit?: string) => ({
  frac: cur != null ? cur / Math.max(1, goal) : undefined,
  goalText: `${tr('of')} ${fmt(goal)}${unit ? ` ${unit}` : ''}`,
});
const NO = (s: Partial<WSpec> & Pick<WSpec, 'label' | 'icon' | 'color'>): WSpec => ({ value: '–', status: undefined, sub: tr('No data'), noData: true, ...s });

export const METRICS: MetricDef[] = [
  { id: 'stress', label: 'Stress', icon: 'happy-outline', color: G.green, to: '/health/heart', build: (c) => {
    const h = helpers(c), v = h.day ? stressOf(c.days, h.day) : undefined;
    const bars = h.week.map((d) => { const x = h.byDate.get(dkey(d)); return x ? stressOf(c.days, x) : undefined; });
    return { label: tr('Stress'), icon: 'happy-outline', color: G.green, value: n(v), frac: v != null ? v / 100 : undefined, zones: ZSTRESS,
      status: v != null ? { text: tr(stressName(v)), color: stressCol(v) } : undefined, sub: v == null ? tr('No data') : undefined, noData: v == null,
      bar: { zones: ZSTRESS, at: v != null ? v / 100 : undefined }, series: { kind: 'bars', data: bars, labels: h.wl, colors: bars.map((b) => (b != null ? stressCol(b) : undefined)) },
      legend: [{ c: G.blue, l: tr('Relaxed'), v: '' }, { c: G.green, l: tr('Balanced'), v: '' }, { c: G.amber, l: tr('Moderate stress'), v: '' }, { c: G.deepRed, l: tr('High stress'), v: '' }],
      stats: [] };
  } },
  { id: 'hrv', label: 'HRV', icon: 'pulse', color: MC.hrv, to: '/health/heart', build: (c) => {
    const h = helpers(c), s = h.stat((d) => d.hrv, 0.2);
    const u = h.usual((d) => d.hrv);
    return { label: tr('HRV'), icon: 'pulse', color: G.green, value: n(h.day?.hrv), unit: 'ms', frac: s.frac, zones: s.zones, status: s.status, noData: h.day?.hrv == null,
      series: { kind: 'bars', data: h.w7((d) => d.hrv), labels: h.wl, band: s.band }, stats: [{ v: n(h.day?.hrv), l: tr('Last night') }, { v: u ? `${n(s.band![0])}–${n(s.band![1])}` : '–', l: tr('Baseline') }] };
  } },
  { id: 'steps', label: 'Steps', icon: 'footsteps', color: G.green, to: '/health/activity', build: (c) => {
    const h = helpers(c), v = h.day?.steps;
    let cum: number[] | undefined;
    if (c.isToday && c.today?.date === c.sel) { let t = 0; cum = c.today.stepsByHour.map((x) => (t += x)); }
    const series: Series = cum ? { kind: 'area', data: cum, goal: c.goals.steps, labels: ['00', '06', '12', '18', '24'] } : { kind: 'bars', data: h.w7((d) => d.steps), labels: h.wl, goal: c.goals.steps };
    return { label: tr('Steps'), icon: 'footsteps', color: G.green, value: n(v), ...goalSpec(v, c.goals.steps, (x) => n(x)), noData: v == null, series,
      stats: [{ v: `${n(v)}`, l: tr('Steps') }, { v: `${n(Math.round((h.day?.distanceM ?? 0) / 100) / 10, 1)} km`, l: tr('Distance') }, { v: `${n(h.day?.exerciseMin)} min`, l: tr('Active time') }, { v: n(Math.max(0, c.goals.steps - (v ?? 0))), l: tr('To goal') }] };
  } },
  { id: 'distance', label: 'Distance', icon: 'navigate', color: '#F0A23A', to: '/health/activity', build: (c) => {
    const h = helpers(c), m = h.day?.distanceM, goalM = 5000;
    const km = m != null ? c.toDist(m) : undefined;
    return { label: tr('Distance'), icon: 'navigate', color: '#F0A23A', value: n(km, 2), unit: c.units.distance, frac: m != null ? m / goalM : undefined,
      goalText: `${tr('of')} ${n(c.toDist(goalM), 0)} ${c.units.distance}`, noData: m == null, series: { kind: 'bars', data: h.w7((d) => d.distanceM), labels: h.wl, goal: goalM },
      stats: [{ v: n(h.day?.steps), l: tr('Steps') }, { v: `${n(h.day?.exerciseMin)} min`, l: tr('Active time') }] };
  } },
  { id: 'heart', label: 'Heart rate', short: 'Heart rate', icon: 'heart', color: MC.heart, to: '/health/heart', build: (c) => {
    const h = helpers(c), v = h.day?.avgHr;
    const line = c.isToday && c.today?.date === c.sel && c.today.hr.length > 3 ? c.today.hr.map((p) => p.bpm) : undefined;
    const zones: Zone[] = [{ to: 0.2, color: '#9CA3AF' }, { to: 0.4, color: G.blue }, { to: 0.6, color: G.green }, { to: 0.8, color: G.amber }, { to: 1, color: G.red }];
    return { label: tr('Heart rate'), short: tr('Heart rate'), icon: 'heart', color: MC.heart, value: n(v), unit: 'bpm', frac: v != null ? (v - 40) / 140 : undefined, zones,
      status: h.day?.restingHr != null ? { text: `${tr('Resting')} ${n(h.day.restingHr)}`, color: MC.heart } : undefined, noData: v == null,
      series: line ? { kind: 'area', data: line, goal: h.day?.restingHr, labels: ['00', '06', '12', '18', '24'] } : { kind: 'bars', data: h.w7((d) => d.avgHr), labels: h.wl },
      stats: [{ v: `${n(v)} bpm`, l: '' }, { v: `${n(h.day?.restingHr)} bpm`, l: tr('Resting') }, { v: `${n(h.day?.minHr)} bpm`, l: tr('Minimum') }, { v: `${n(h.day?.maxHr)} bpm`, l: tr('Maximum') }] };
  } },
  { id: 'sleep', label: 'Sleep', icon: 'moon', color: '#1E9BF0', to: '/health/sleep', build: (c) => {
    const h = helpers(c), d = h.day, v = d?.sleepMin, sc = d ? sleepScore(d, c.goals.sleepMin) : null;
    const C = { deep: '#0B57A6', light: '#1E9BF0', rem: '#E040C8', awake: MC.awake };
    const clock = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
    return { label: tr('Sleep'), icon: 'moon', color: '#1E9BF0', value: v != null ? fmtSleep(Math.round(v)).replace(/\s/g, '').replace('h', ':').replace('m', '') : '–', ...goalSpec(v, c.goals.sleepMin, (x) => fmtSleep(x)),
      status: sc != null ? { text: `${tr('Score')} ${sc}`, color: '#1E9BF0' } : undefined, noData: v == null,
      seg: d?.deepMin != null ? [{ v: d.deepMin ?? 0, color: C.deep }, { v: d.lightMin ?? 0, color: C.light }, { v: d.remMin ?? 0, color: C.rem }, { v: d.awakeMin ?? 0, color: C.awake }] : undefined,
      series: d?.stages?.length ? { kind: 'stages', segs: d.stages, labels: [clock(d.bedtime), clock(d.wakeTime)] } : { kind: 'bars', data: h.w7((x) => x.sleepMin), labels: h.wl, goal: c.goals.sleepMin },
      legend: [{ c: C.deep, l: tr('Deep'), v: fmtSleep(d?.deepMin ?? 0) }, { c: C.light, l: tr('Light'), v: fmtSleep(d?.lightMin ?? 0) }, { c: C.rem, l: tr('REM'), v: fmtSleep(d?.remMin ?? 0) }, { c: C.awake, l: tr('Awake'), v: fmtSleep(d?.awakeMin ?? 0) }],
      stats: [{ v: `${clock(d?.bedtime)} – ${clock(d?.wakeTime)}`, l: '' }] };
  } },
  { id: 'sleepScore', label: 'Sleep score', icon: 'moon-outline', color: '#1E9BF0', to: '/health/sleep', build: (c) => {
    const h = helpers(c), sc = h.day ? sleepScore(h.day, c.goals.sleepMin) : null;
    const bars = h.w7((d) => sleepScore(d, c.goals.sleepMin) ?? undefined);
    const d = h.day;
    return { label: tr('Sleep score'), short: tr('Sleep score'), icon: 'moon-outline', color: '#1E9BF0', value: n(sc), frac: sc != null ? sc / 100 : undefined, noData: sc == null,
      status: sc != null ? { text: tr(sc >= 80 ? 'Good' : sc >= 60 ? 'Fair' : 'Low'), color: '#1E9BF0' } : undefined, series: { kind: 'bars', data: bars, labels: h.wl },
      seg: d?.deepMin != null ? [{ v: d.deepMin ?? 0, color: '#0B57A6' }, { v: d.lightMin ?? 0, color: '#1E9BF0' }, { v: d.remMin ?? 0, color: '#E040C8' }, { v: d.awakeMin ?? 0, color: MC.awake }] : undefined,
      legend: [{ c: '#0B57A6', l: tr('Deep'), v: fmtSleep(d?.deepMin ?? 0) }, { c: '#1E9BF0', l: tr('Light'), v: fmtSleep(d?.lightMin ?? 0) }, { c: '#E040C8', l: tr('REM'), v: fmtSleep(d?.remMin ?? 0) }, { c: MC.awake, l: tr('Awake'), v: fmtSleep(d?.awakeMin ?? 0) }],
      stats: [{ v: d?.sleepMin != null ? fmtSleep(Math.round(d.sleepMin)) : '–', l: tr('Asleep') }] };
  } },
  { id: 'spo2', label: 'Blood oxygen', short: 'SpO2', icon: 'water', color: G.green, to: '/health/body', build: (c) => {
    const h = helpers(c), v = h.day?.spo2;
    return { label: 'SpO2', icon: 'water', color: G.green, value: n(v, 0), unit: '%', frac: v != null ? (v - 85) / 15 : undefined, noData: v == null, status: v != null ? { text: tr(v >= 95 ? 'Normal' : 'Low'), color: v >= 95 ? G.green : G.amber } : undefined,
      series: { kind: 'bars', data: h.w7((d) => d.spo2), labels: h.wl, colors: h.w7((d) => d.spo2).map((x) => (x == null ? undefined : x >= 95 ? G.green : G.amber)) }, stats: [{ v: `${n(v)}%`, l: '' }] };
  } },
  { id: 'active', label: 'Active time', icon: 'stopwatch', color: MC.exercise, to: '/health/activity', build: (c) => {
    const h = helpers(c), v = h.day?.exerciseMin;
    return { label: tr('Active time'), icon: 'stopwatch', color: MC.exercise, value: v != null ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : '–', ...goalSpec(v, c.goals.exerciseMin, (x) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`),
      noData: v == null, series: { kind: 'bars', data: h.w7((d) => d.exerciseMin), labels: h.wl, goal: c.goals.exerciseMin },
      stats: [{ v: n(h.day?.steps), l: tr('Steps') }, { v: `${n((h.day?.distanceM ?? 0) / 1000, 1)} km`, l: tr('Distance') }, { v: `${n(Math.max(0, c.goals.exerciseMin - (v ?? 0)))} min`, l: tr('To goal') }] };
  } },
  { id: 'calories', label: 'Calories', icon: 'flame-outline', color: '#3B82F6', to: '/health/activity', build: (c) => {
    const h = helpers(c), t = h.day?.totalKcal, a = h.day?.activeKcal;
    const rest = t != null && a != null ? Math.max(0, t - a) : undefined;
    return { label: tr('Calories'), icon: 'flame-outline', color: '#3B82F6', value: n(t), noData: t == null, sub: a != null ? `${n(a)} ${tr('active')}` : undefined, frac: t != null && a != null ? 1 - a / Math.max(1, t) : undefined,
      seg: t != null && a != null ? [{ v: rest ?? 0, color: '#3B82F6' }, { v: a, color: '#DC3A32' }] : undefined,
      series: { kind: 'stack', data: h.week.map((d) => { const x = h.byDate.get(dkey(d)); return { a: Math.max(0, (x?.totalKcal ?? 0) - (x?.activeKcal ?? 0)), b: x?.activeKcal ?? 0 }; }), colorA: '#3B82F6', colorB: '#DC3A32', labels: h.wl },
      stats: [{ v: `${n(rest)} kcal`, l: tr('Resting') }, { v: `${n(a)} kcal`, l: tr('Active') }] };
  } },
  { id: 'activeCal', label: 'Active calories', icon: 'flame', color: '#DC3A32', to: '/health/activity', build: (c) => {
    const h = helpers(c), a = h.day?.activeKcal;
    return { label: tr('Active calories'), icon: 'flame', color: '#DC3A32', value: n(a), ...goalSpec(a, c.goals.moveKcal, (x) => n(x)), noData: a == null,
      series: { kind: 'bars', data: h.w7((d) => d.activeKcal), labels: h.wl, goal: c.goals.moveKcal },
      stats: [{ v: n(a), l: '' }, { v: `${n(Math.max(0, (h.day?.totalKcal ?? 0) - (a ?? 0)))} kcal`, l: tr('Resting') }, { v: n(Math.max(0, c.goals.moveKcal - (a ?? 0))), l: tr('To goal') }] };
  } },
  { id: 'resp', label: 'Respiratory rate', short: 'Respiratory', icon: 'cloud-outline', color: '#3B82F6', to: '/health/body', build: (c) => {
    const h = helpers(c), s = h.stat((d) => d.respRate, 0.15);
    return { label: tr('Respiratory rate'), short: tr('Respiratory'), icon: 'cloud-outline', color: '#3B82F6', value: n(h.day?.respRate), unit: tr('br/min'), frac: s.frac, zones: s.zones, status: s.status, noData: h.day?.respRate == null,
      series: { kind: 'line', data: h.l30((d) => d.respRate), labels: h.span(), band: s.band }, stats: [{ v: n(h.day?.respRate), l: '' }] };
  } },
  { id: 'weight', label: 'Weight', icon: 'scale-outline', color: G.green, to: '/health/body', build: (c) => {
    const h = helpers(c), kg = h.day?.weightKg ?? [...h.upto].reverse().find((d) => d.weightKg != null)?.weightKg;
    const v = kg != null ? c.toWeight(kg) : undefined;
    const dl = h.delta30((d) => (d.weightKg != null ? c.toWeight(d.weightKg) : undefined));
    return { label: tr('Weight'), icon: 'scale-outline', color: G.green, value: n(v, 1), unit: c.units.weight, noData: v == null, sub: dl ? `${dl} ${c.units.weight} ${tr('in 30 days')}` : undefined, frac: v != null ? 0.3 : undefined,
      series: { kind: 'line', data: h.l30((d) => (d.weightKg != null ? c.toWeight(d.weightKg) : undefined)), labels: h.span() }, stats: [] };
  } },
  { id: 'bodyfat', label: 'Body fat', short: 'Body fat', icon: 'scale-outline', color: G.green, to: '/health/body', build: (c) => {
    const h = helpers(c), v = h.day?.bodyFatPct ?? [...h.upto].reverse().find((d) => d.bodyFatPct != null)?.bodyFatPct;
    const zones: Zone[] = [{ to: 0.06, color: G.amber }, { to: 0.4, color: G.green }, { to: 1, color: G.red }];
    return { label: tr('Body fat'), short: tr('Body fat'), icon: 'scale-outline', color: G.green, value: n(v, 1), unit: '%', noData: v == null, status: v != null ? { text: tr(v < 25 ? 'Healthy' : 'High'), color: v < 25 ? G.green : G.red } : undefined,
      frac: v != null ? Math.min(1, v / 40) : undefined, bar: { zones, at: v != null ? Math.min(1, v / 40) : undefined }, series: { kind: 'line', data: h.l30((d) => d.bodyFatPct), labels: h.span() }, stats: [] };
  } },
  { id: 'vo2', label: 'VO₂ max', icon: 'speedometer', color: '#10B981', to: '/health/heart', build: (c) => {
    const h = helpers(c), r = [...h.upto].reverse().find((d) => d.vo2max != null), v = r?.vo2max;
    const zones: Zone[] = [{ to: 0.3, color: '#DC3A32' }, { to: 0.5, color: '#F6A609' }, { to: 0.7, color: '#10B981' }, { to: 0.88, color: '#0EA5E9' }, { to: 1, color: '#8B5CF6' }];
    const dl = h.delta30((d) => d.vo2max);
    return { label: tr('VO₂ max'), icon: 'speedometer', color: '#10B981', value: n(v, 1), frac: v != null ? Math.min(1, Math.max(0, (v - 20) / 50)) : undefined, zones, noData: v == null,
      status: v != null ? { text: tr(v >= 45 ? 'Good' : v >= 35 ? 'Fair' : 'Low'), color: '#10B981' } : undefined, sub: dl,
      series: { kind: 'line', data: h.l30((d) => d.vo2max), labels: h.span(), bands: v != null ? [{ from: 38, to: 60, color: '#10B981' }, { from: 30, to: 38, color: '#F6A609' }] : undefined }, stats: [{ v: dl ?? '–', l: tr('Change') }] };
  } },
  { id: 'readiness', label: 'Training readiness', short: 'Readiness', icon: 'barbell-outline', color: '#2196F3', to: '/health', build: (c) => {
    const h = helpers(c), r = readiness(c.days, c.sel, c.goals.sleepMin);
    const zones: Zone[] = [{ to: 0.25, color: G.red }, { to: 0.5, color: G.amber }, { to: 0.75, color: G.green }, { to: 0.92, color: '#2196F3' }, { to: 1, color: '#9333EA' }];
    const sc = r?.score;
    return { label: tr('Training readiness'), short: tr('Readiness'), icon: 'barbell-outline', color: '#2196F3', value: n(sc), frac: sc != null ? sc / 100 : undefined, zones, noData: sc == null,
      status: sc != null ? { text: tr(sc >= 75 ? 'High' : sc >= 50 ? 'Moderate' : 'Low'), color: '#2196F3' } : undefined,
      series: { kind: 'bars', data: h.week.map((d) => { const x = readiness(c.days, dkey(d), c.goals.sleepMin); return x?.score; }), labels: h.wl },
      legend: [{ c: G.green, l: tr('HRV'), v: `${n(h.day?.hrv)} ms` }, { c: G.green, l: tr('Sleep'), v: n(h.day ? sleepScore(h.day, c.goals.sleepMin) : null) }, { c: '#6B7280', l: tr('Resting HR'), v: `${n(h.day?.restingHr)} bpm` }, { c: '#38BDF8', l: tr('Stress'), v: n(h.day ? stressOf(c.days, h.day) : undefined) }],
      stats: [{ v: n(sc), l: '' }] };
  } },
  { id: 'load', label: 'Training load', short: 'Training load', icon: 'trending-up', color: '#2E9E4F', to: '/health/activity', build: (c) => {
    const h = helpers(c), acute = (end: number) => { const a = h.upto.slice(Math.max(0, end - 7), end).map((d) => d.activeKcal).filter(num); return a.length ? a.reduce((s, x) => s + x, 0) : undefined; };
    const end = h.upto.length, v = acute(end);
    const chronic = (() => { const parts = [0, 1, 2, 3].map((i) => acute(end - i * 7)).filter(num); return mean(parts); })();
    const line = h.upto.slice(-30).map((_, i, arr) => acute(end - arr.length + i + 1)).filter(num);
    const zones: Zone[] = [{ to: 0.25, color: '#D1D5DB' }, { to: 0.7, color: G.green }, { to: 1, color: G.red }];
    return { label: tr('Training load'), short: tr('Training load'), icon: 'trending-up', color: '#2E9E4F', value: n(v), noData: v == null || chronic == null, frac: v != null && chronic ? Math.min(1, v / (chronic * 2)) : undefined, zones,
      status: v != null && chronic ? { text: tr(v < chronic * 0.8 ? 'Low' : v > chronic * 1.3 ? 'High' : 'Optimal'), color: v < chronic * 0.8 ? '#6B7280' : v > chronic * 1.3 ? G.red : G.green } : undefined,
      series: { kind: 'line', data: line, labels: h.span(), band: chronic ? [chronic * 0.8, chronic * 1.3] : undefined }, stats: [{ v: n(chronic), l: tr('Chronic') }, { v: chronic ? `${n(chronic * 0.8)}–${n(chronic * 1.3)}` : '–', l: tr('Optimal') }] };
  } },
  // Sem fonte de dado no aparelho (precisam de balança inteligente, medidor de pressão ou relógio compatível): aparecem em "Sem dispositivo compatível".
  { id: 'bodywater', label: 'Body water', icon: 'water-outline', color: '#0EA5E9', to: '/health/body', build: () => NO({ label: tr('Body water'), icon: 'water-outline', color: '#0EA5E9', unit: '%', frac: 0, series: { kind: 'line', data: [], labels: [] } }) },
  { id: 'bmi', label: 'BMI', icon: 'body-outline', color: G.green, to: '/health/body', build: () => NO({ label: 'BMI', icon: 'body-outline', color: G.green, bar: { zones: [{ to: 0.2, color: G.amber }, { to: 0.45, color: G.green }, { to: 0.7, color: G.amber }, { to: 1, color: G.red }] } }) },
  { id: 'bmr', label: 'BMR', icon: 'flame-outline', color: '#0EA5E9', to: '/health/body', build: () => NO({ label: 'BMR', icon: 'flame-outline', color: '#0EA5E9', unit: 'kcal', frac: 0 }) },
  { id: 'muscle', label: 'Muscle', icon: 'barbell-outline', color: '#0EA5E9', to: '/health/body', build: () => NO({ label: tr('Muscle'), icon: 'barbell-outline', color: '#0EA5E9', unit: 'kg', frac: 0 }) },
  { id: 'bodyenergy', label: 'Body energy', icon: 'flash-outline', color: G.green, to: '/health', build: () => NO({ label: tr('Body energy'), icon: 'flash-outline', color: G.green, unit: '%', frac: 0 }) },
  { id: 'hydration', label: 'Hydration', icon: 'beaker-outline', color: '#29B6F6', to: '/health', build: () => NO({ label: tr('Hydration'), icon: 'beaker-outline', color: '#29B6F6', unit: 'L', frac: 0, goalText: `${tr('of')} 2 L` }) },
  { id: 'pai', label: 'PAI', icon: 'walk-outline', color: '#1E6BF0', to: '/health/activity', build: () => NO({ label: 'PAI', icon: 'walk-outline', color: '#1E6BF0', frac: 0 }) },
  { id: 'bp', label: 'Blood pressure', short: 'Blood pressure', icon: 'speedometer-outline', color: G.green, to: '/health/body', build: () => NO({ label: tr('Blood pressure'), icon: 'speedometer-outline', color: G.green, unit: 'mmHg', bar: { zones: [{ to: 0.3, color: G.green }, { to: 0.5, color: G.lime }, { to: 0.7, color: G.amber }, { to: 1, color: G.red }] } }) },
  { id: 'goals', label: 'Goals', icon: 'checkmark-done', color: G.green, to: '/health', special: 'goals', variants: 3, build: () => NO({ label: tr('Goals'), icon: 'checkmark-done', color: G.green }) },
  { id: 'day24', label: '24 Hours', icon: 'calendar-outline', color: '#1E9BF0', to: '/health', special: 'day24', variants: 3, build: () => NO({ label: tr('24 Hours'), icon: 'calendar-outline', color: '#1E9BF0' }) },
];
export const METRIC = (id: string) => METRICS.find((m) => m.id === id);
/** Métricas com dado de verdade no aparelho (as outras vão para "Sem dispositivo compatível"). */
export const hasDataFor = (m: MetricDef, c: Ctx) => !m.build(c).noData || m.special === 'goals' || m.special === 'day24';

/** Painel padrão: os medidores principais primeiro, como no painel de referência. */
export const DEFAULT_DASH: { m: string; v: number }[] = [
  { m: 'goals', v: 3 }, { m: 'stress', v: 2 }, { m: 'hrv', v: 2 }, { m: 'steps', v: 2 }, { m: 'distance', v: 2 }, { m: 'heart', v: 2 }, { m: 'vo2', v: 2 },
  { m: 'sleep', v: 2 }, { m: 'spo2', v: 2 }, { m: 'active', v: 2 }, { m: 'activeCal', v: 2 }, { m: 'calories', v: 2 }, { m: 'resp', v: 2 }, { m: 'weight', v: 2 }, { m: 'bodyfat', v: 2 },
];
