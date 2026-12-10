/**
 * Catálogo de widgets da Saúde: para cada métrica, monta o `WSpec` do dia escolhido a partir dos dados do aparelho.
 * Sem dado = valor "–" e faixa vazia (nunca 0 inventado). Estresse, prontidão e carga de treino são indicadores NOSSOS (não médicos).
 */
import { fmtSleep, readiness, sleepScore, type DayHealth, type Goals, type Intraday } from './health';
import { MC, STATUS_COLOR } from './kit';
import { usualRange } from './core/detail';
import { ADVICE_LABEL, LOAD_HIGH, LOAD_LOW, trainAdvice, trainingLoad, type Session } from './core/load';
import { stateOf, STRESS_STATES, stressSummary, stressValue, type StressDay } from './core/stress';
import { colors, locale, tr, weekdayShort, type BpReading } from './host';
import type { Series, WSpec, Zone } from './widgets';
import type { Href } from 'expo-router';

export type Ctx = { days: DayHealth[]; today: Intraday | null; goals: Goals; sel: string; isToday: boolean; units: { weight: 'kg' | 'lbs'; distance: 'km' | 'mi' }; toDist: (m: number) => number; toWeight: (kg: number) => number; bp?: BpReading[];
  /** Estresse medido pelo relógio (por dia) e os ajustes do widget que está sendo desenhado. */ stress?: StressDay[]; opt?: Record<string, string>;
  /** Treinos do app (séries de trabalho), para a carga de treino. */ sessions?: Session[] };
/** Ajuste próprio de um widget (a lista de cada um será definida depois; a tela Configuration já mostra o que vier aqui). */
export type WidgetSetting = {
  id: string; label: string; kind: 'text' | 'choice' | 'toggle'; icon?: WSpec['icon']; hint?: string;
  /** `choice`: opções (texto em inglês, traduzido na tela); padrão em `def` ('on'/'off' no `toggle`) */ options?: string[]; def?: string;
  /** Só vale com outro ajuste (liga/desliga) ligado; senão aparece apagado. */ requires?: string;
};
/** Item salvo do painel + ajustes próprios (`s`, só no aparelho junto com o painel). */
export type WItem = { id: string; m: string; v: number; s?: Record<string, string> };
/** Ajustes que todo widget tem (o título personalizado); os próprios de cada métrica vêm depois. */
export const COMMON_SETTINGS: WidgetSetting[] = [
  { id: 'title', label: 'Custom title', kind: 'text', icon: 'pricetag-outline', hint: 'Replaces the default widget title. Leave empty to use the default.' },
  { id: 'legend', label: 'Show legend', kind: 'toggle', icon: 'list-outline', def: 'off', hint: 'Show a legend below the widget explaining the colors' },
];
/** Valor de um ajuste do item (ou o padrão). */
export const settingOf = (it: { m: string; v: number; s?: Record<string, string> }, id: string) =>
  it.s?.[id] ?? settingsOf(it.m, it.v).find((x) => x.id === id)?.def;
export const isOn = (it: { m: string; v: number; s?: Record<string, string> }, id: string) => settingOf(it, id) === 'on';
/**
 * Um widget do painel. Para criar um novo basta uma entrada aqui: `build` monta os números do dia, `variants` diz quantas
 * variações ele tem (padrão 5, nomes em `variantNames`), `kinds` = tipos de dado que vêm do relógio (aparecem em Devices)
 * e `settings` = ajustes próprios de cada variação.
 */
export type MetricDef = {
  short?: string; id: string; label: string; icon: WSpec['icon']; color: string; to: Href; build: (c: Ctx) => WSpec; special?: 'goals' | 'day24';
  variants?: number; variantNames?: string[]; kinds?: string[]; settings?: (variant: number) => WidgetSetting[];
  /** Variações que ocupam a largura toda (padrão: 4 e 5; nos especiais, 1 e 2). */ wide?: number[];
};
/** Cartões fixos da tela Hoje: entram no painel como item `card:<id>` (uma variação só) e se movem, saem e voltam como os widgets. */
export type CardDef = { id: string; label: string; icon: WSpec['icon']; color: string; kinds: string[] };
export const CARD_PREFIX = 'card:';
export const CARDS: CardDef[] = [
  { id: 'activity', label: 'Activity', icon: 'flame', color: MC.move, kinds: ['Steps'] },
  { id: 'readiness', label: 'Readiness', icon: 'speedometer', color: MC.hrv, kinds: ['Sleep', 'HRV', 'Resting heart rate'] },
  { id: 'insight', label: "Today's insight", icon: 'bulb', color: MC.calories, kinds: ['Sleep', 'HRV', 'Resting heart rate', 'Steps'] },
  { id: 'vitals', label: 'Vitals', icon: 'fitness', color: MC.heart, kinds: ['Resting heart rate', 'HRV', 'Oxygen saturation', 'Respiratory rate'] },
  { id: 'week', label: 'This week vs last week', icon: 'calendar', color: MC.exercise, kinds: ['Sleep', 'Steps', 'Resting heart rate'] },
  { id: 'goals', label: 'Goals', icon: 'flag', color: MC.floors, kinds: ['Steps', 'Sleep'] },
];
export const cardOf = (m: string) => (m.startsWith(CARD_PREFIX) ? CARDS.find((x) => x.id === m.slice(CARD_PREFIX.length)) : undefined);
/** Nomes padrão das 5 variações (mesma ordem de `Widget` em widgets.tsx). */
export const VARIANT_NAMES = ['Gauge', 'Gauge and chart', 'Value and range', 'Wide', 'Large'];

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
  /** Faixa típica (média dos 14 dias anteriores ± tol) e diferença para a média, como o antigo cartão Sinais vitais. */
  const vital = (f: (d: DayHealth) => number | undefined, tol: number, abs?: boolean, dec = 0, rangeDec = dec, cap = Infinity): WSpec['vital'] => {
    const u = usual(f);
    if (!u) return undefined;
    const dev = abs ? tol : u.base * tol;
    const d = u.cur - u.base, sign = d > 0 ? '+' : d < 0 ? '−' : '';
    return {
      range: `${n(u.base - dev, rangeDec)}–${n(Math.min(cap, u.base + dev), rangeDec)}`,
      diff: Math.abs(d) < dev * 0.15 ? tr('steady') : `${sign}${n(Math.abs(d), dec)}`,
      ok: Math.abs(d) <= dev,
    };
  };
  const stat = (f: (d: DayHealth) => number | undefined, tol: number, abs?: boolean) => {
    const u = usual(f);
    if (!u) return {};
    const r = usualRange(u.cur, u.base, tol, abs), dev = u.base - r.lo, ok = r.ok;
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
  const asOf = (d?: DayHealth) => (d && d.date !== c.sel ? shortD(d.date) : undefined);
  return { byDate, day, week, wl, w7, upto, l30, span, usual, stat, vital, delta30, asOf };
}

export const stressOf = (days: DayHealth[], d: DayHealth) => {
  const prior = days.filter((x) => x.date < d.date).slice(-14);
  const hs = prior.map((x) => x.hrv).filter(num), rs = prior.map((x) => x.restingHr).filter(num);
  const hb = mean(hs), rb = mean(rs);
  if (d.hrv == null || hb == null || hs.length < 3) return undefined;
  const rDev = d.restingHr != null && rb ? (d.restingHr - rb) / rb : 0;
  return Math.round(Math.max(0, Math.min(100, 35 + 120 * ((hb - d.hrv) / hb) + 150 * rDev)));
};
export const stressName = (v: number) => (v < 25 ? 'Relaxed' : v < 50 ? 'Balanced' : v < 75 ? 'Moderate stress' : 'High stress');
export const stressCol = (v: number) => (v < 25 ? G.blue : v < 50 ? G.green : v < 75 ? G.amber : G.deepRed);

/** Cartão com as leituras do relógio: gráfico de 00 a 24 h e o tempo em cada estado. */
const bandStress = (c: Ctx, d: StressDay): WSpec => {
  const s = stressSummary(d.values), v = stressValue(d.values, c.opt?.value), st = v != null ? stateOf(v) : undefined;
  const color = st != null ? STRESS_STATES[st].color : G.green;
  const dur = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
  return {
    label: tr('Stress'), icon: 'happy-outline', color, value: n(v), frac: v != null ? v / 100 : undefined,
    zones: STRESS_STATES.map((x, i) => ({ to: i < 3 ? STRESS_STATES[i + 1].min / 100 : 1, color: x.color })),
    status: st != null ? { text: tr(STRESS_STATES[st].label), color } : undefined,
    bar: undefined, arcColor: color, asOf: d.date !== c.sel ? shortD(d.date) : undefined,
    series: {
      kind: 'bars', data: d.values.map((x) => x || undefined), max: 100, spread: true, labels: ['00', '06', '12', '18', '24'],
      colors: d.values.map((x) => { const i = stateOf(x); return i != null ? STRESS_STATES[i].color : undefined; }),
    },
    legend: STRESS_STATES.map((x, i) => ({ c: x.color, l: tr(x.label), v: dur(s.minutes[i]) })),
    dist: s.minutes.map((m, i) => ({ v: m, color: STRESS_STATES[i].color })),
    stats: [],
  };
};

const goalSpec = (cur: number | undefined, goal: number, fmt: (v: number) => string, unit?: string) => ({
  frac: cur != null ? cur / Math.max(1, goal) : undefined,
  goalText: `${tr('of')} ${fmt(goal)}${unit ? ` ${unit}` : ''}`,
});
const NO = (s: Partial<WSpec> & Pick<WSpec, 'label' | 'icon' | 'color'>): WSpec => ({ value: '–', status: undefined, sub: tr('No data'), noData: true, ...s });

/** Widget simples de uma métrica do dia (valor, arco de `lo` a `hi`, 7 dias); sem valor no dia = "Sem dados". */
function simple(c: Ctx, f: (d: DayHealth) => number | undefined, base: Pick<WSpec, 'label' | 'icon' | 'color'> & { unit?: string },
  o: { dec?: number; lo: number; hi: number; kind: 'line' | 'bars'; goal?: number }): WSpec {
  const h = helpers(c), v = h.day ? f(h.day) : undefined;
  if (v == null) return NO({ ...base, frac: 0 });
  const dec = o.dec ?? 0;
  return { ...base, value: n(v, dec), frac: Math.max(0, Math.min(1, (v - o.lo) / (o.hi - o.lo))), noData: false,
    series: o.kind === 'bars' ? { kind: 'bars', data: h.w7(f), labels: h.wl, goal: o.goal }
      : (() => { const w = h.w7(f), keep = w.map((x, i) => (x != null ? i : -1)).filter((i) => i >= 0); return { kind: 'line' as const, data: keep.map((i) => w[i]!), labels: keep.map((i) => h.wl[i]) }; })(),
    stats: [{ v: `${n(v, dec)}${base.unit ? ` ${base.unit}` : ''}`, l: '' }] };
}

export const METRICS: MetricDef[] = [
  { id: 'stress', label: 'Stress', icon: 'happy-outline', color: G.green, to: '/health/metric?id=stress', variants: 9, wide: [4, 5, 9],
    // 1–5 = as variações de sempre; 6–9 = pedidas pelo Rod (2026-12-07) a partir das referências do relógio
    variantNames: ['Gauge', 'Gauge and chart', 'Value and range', 'Wide', 'Large', 'Progress arc', 'Time in each state', 'Value and chart', 'Gauge with time in each state'],
    settings: () => [{ id: 'value', label: 'Value', kind: 'choice', icon: 'time-outline', def: 'Latest value', hint: 'Which stress reading the widget shows',
      options: ['Daily average', 'Latest value', 'Average of the last 15 minutes', 'Average of the last 30 minutes', 'Average of the last 60 minutes'] }],
    build: (c) => {
    // Leitura do relógio vale do dia escolhido até 1 dia antes (com a data ao lado); mais velha não passa por leitura do dia
    const prev = (() => { const x = new Date(`${c.sel}T12:00:00`); x.setDate(x.getDate() - 1); return dkey(x); })();
    const measured = [...(c.stress ?? [])].sort((a, b) => b.date.localeCompare(a.date)).find((d) => d.date <= c.sel && d.date >= prev && stressSummary(d.values).count > 0);
    if (measured) return bandStress(c, measured);
    const h = helpers(c), v = h.day ? stressOf(c.days, h.day) : undefined;
    const bars = h.week.map((d) => { const x = h.byDate.get(dkey(d)); return x ? stressOf(c.days, x) : undefined; });
    // Quantos dos últimos 7 dias caíram em cada estado (ainda não há estresse ao longo do dia: o "tempo em cada estado" é em dias)
    const cnt = [0, 0, 0, 0];
    bars.forEach((b) => { if (b != null) cnt[b < 25 ? 0 : b < 50 ? 1 : b < 75 ? 2 : 3] += 1; });
    const days = (k: number) => `${n(k)} ${tr(k === 1 ? 'day' : 'days')}`;
    const sc = [G.blue, G.green, G.amber, G.deepRed];
    return { label: tr('Stress'), icon: 'happy-outline', color: G.green, value: n(v), frac: v != null ? v / 100 : undefined, zones: ZSTRESS,
      status: v != null ? { text: tr(stressName(v)), color: stressCol(v) } : undefined, sub: v == null ? tr('No data') : undefined, noData: v == null,
      bar: { zones: ZSTRESS, at: v != null ? v / 100 : undefined }, series: { kind: 'bars', data: bars, labels: h.wl, colors: bars.map((b) => (b != null ? stressCol(b) : undefined)) },
      legend: [{ c: G.blue, l: tr('Relaxed'), v: days(cnt[0]) }, { c: G.green, l: tr('Balanced'), v: days(cnt[1]) }, { c: G.amber, l: tr('Moderate stress'), v: days(cnt[2]) }, { c: G.deepRed, l: tr('High stress'), v: days(cnt[3]) }],
      dist: cnt.map((k, i) => ({ v: k, color: sc[i] })), legendNote: tr('Last 7 days'), arcColor: v != null ? stressCol(v) : undefined,
      stats: [] };
  } },
  { id: 'hrv', label: 'HRV', icon: 'pulse', color: MC.hrv, to: '/health/metric?id=hrv', build: (c) => {
    const h = helpers(c), s = h.stat((d) => d.hrv, 0.2);
    return { label: tr('HRV'), icon: 'pulse', color: G.green, value: n(h.day?.hrv), unit: 'ms', frac: s.frac, zones: s.zones, status: s.status, noData: h.day?.hrv == null,
      series: { kind: 'bars', data: h.w7((d) => d.hrv), labels: h.wl, band: s.band }, stats: [{ v: n(h.day?.hrv), l: tr('Last night') }], vital: h.vital((d) => d.hrv, 0.2) };
  } },
  { id: 'steps', label: 'Steps', icon: 'footsteps', color: G.green, to: '/health/metric?id=steps', build: (c) => {
    const h = helpers(c), v = h.day?.steps;
    let cum: number[] | undefined;
    if (c.isToday && c.today?.date === c.sel) { let t = 0; cum = c.today.stepsByHour.map((x) => (t += x)); }
    const series: Series = cum ? { kind: 'area', data: cum, goal: c.goals.steps, labels: ['00', '06', '12', '18', '24'] } : { kind: 'bars', data: h.w7((d) => d.steps), labels: h.wl, goal: c.goals.steps };
    return { label: tr('Steps'), icon: 'footsteps', color: G.green, value: n(v), ...goalSpec(v, c.goals.steps, (x) => n(x)), noData: v == null, series,
      stats: [{ v: `${n(v)}`, l: tr('Steps') }, { v: `${n(c.toDist(h.day?.distanceM ?? 0), 1)} ${c.units.distance}`, l: tr('Distance') }, { v: `${n(h.day?.exerciseMin)} min`, l: tr('Active time') }, { v: n(Math.max(0, c.goals.steps - (v ?? 0))), l: tr('To goal') }] };
  } },
  { id: 'distance', label: 'Distance', icon: 'navigate', color: '#F0A23A', to: '/health/metric?id=distance', build: (c) => {
    const h = helpers(c), m = h.day?.distanceM, goalM = c.goals.distanceM;
    const km = m != null ? c.toDist(m) : undefined;
    return { label: tr('Distance'), icon: 'navigate', color: '#F0A23A', value: n(km, 2), unit: c.units.distance, frac: m != null ? m / goalM : undefined,
      goalText: `${tr('of')} ${n(c.toDist(goalM), c.toDist(goalM) % 1 ? 1 : 0)} ${c.units.distance}`, noData: m == null, series: { kind: 'bars', data: h.w7((d) => d.distanceM), labels: h.wl, goal: goalM },
      stats: [{ v: n(h.day?.steps), l: tr('Steps') }, { v: `${n(h.day?.exerciseMin)} min`, l: tr('Active time') }] };
  } },
  { id: 'heart', label: 'Heart rate', short: 'Rate', // o coração já diz que é cardíaca (Rod)
    icon: 'heart', color: MC.heart, to: '/health/metric?id=hr', build: (c) => {
    const h = helpers(c), v = h.day?.avgHr;
    const line = c.isToday && c.today?.date === c.sel && c.today.hr.length > 3 ? c.today.hr.map((p) => p.bpm) : undefined;
    const zones: Zone[] = [{ to: 0.2, color: '#9CA3AF' }, { to: 0.4, color: G.blue }, { to: 0.6, color: G.green }, { to: 0.8, color: G.amber }, { to: 1, color: G.red }];
    return { label: tr('Heart rate'), short: tr('Rate'), icon: 'heart', color: MC.heart, value: n(v), unit: 'bpm', frac: v != null ? (v - 40) / 140 : undefined, zones,
      status: h.day?.restingHr != null ? { text: `${tr('Resting')} ${n(h.day.restingHr)}`, color: MC.heart } : undefined, noData: v == null,
      series: line ? { kind: 'area', data: line, goal: h.day?.restingHr, labels: ['00', '06', '12', '18', '24'] } : { kind: 'bars', data: h.w7((d) => d.avgHr), labels: h.wl },
      stats: [{ v: `${n(v)} bpm`, l: '' }, { v: `${n(h.day?.restingHr)} bpm`, l: tr('Resting') }, { v: `${n(h.day?.minHr)} bpm`, l: tr('Minimum') }, { v: `${n(h.day?.maxHr)} bpm`, l: tr('Maximum') }] };
  } },
  { id: 'rhr', label: 'Resting HR', icon: 'heart', color: MC.heart, to: '/health/metric?id=rhr', build: (c) => {
    const h = helpers(c), s = h.stat((d) => d.restingHr, 0.1);
    return { label: tr('Resting HR'), icon: 'heart', color: MC.heart, value: n(h.day?.restingHr), unit: 'bpm', frac: s.frac, zones: s.zones, status: s.status, noData: h.day?.restingHr == null,
      series: { kind: 'bars', data: h.w7((d) => d.restingHr), labels: h.wl, band: s.band }, stats: [{ v: `${n(h.day?.restingHr)} bpm`, l: '' }], vital: h.vital((d) => d.restingHr, 0.1) };
  } },
  { id: 'floors', label: 'Floors', icon: 'trending-up', color: MC.floors, to: '/health/metric?id=floors', build: (c) => {
    const h = helpers(c), v = h.day?.floors;
    return { label: tr('Floors'), icon: 'trending-up', color: MC.floors, value: n(v), ...goalSpec(v, c.goals.floors, (x) => n(x)), noData: v == null,
      series: { kind: 'bars', data: h.w7((d) => d.floors), labels: h.wl, goal: c.goals.floors }, stats: [{ v: n(v), l: '' }] };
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
    return { label: tr('Sleep score'), short: tr('Sleep'), icon: 'moon-outline', color: '#1E9BF0', value: n(sc), frac: sc != null ? sc / 100 : undefined, noData: sc == null,
      status: sc != null ? { text: tr(sc >= 80 ? 'Good' : sc >= 60 ? 'Fair' : 'Low'), color: '#1E9BF0' } : undefined, series: { kind: 'bars', data: bars, labels: h.wl },
      seg: d?.deepMin != null ? [{ v: d.deepMin ?? 0, color: '#0B57A6' }, { v: d.lightMin ?? 0, color: '#1E9BF0' }, { v: d.remMin ?? 0, color: '#E040C8' }, { v: d.awakeMin ?? 0, color: MC.awake }] : undefined,
      legend: [{ c: '#0B57A6', l: tr('Deep'), v: fmtSleep(d?.deepMin ?? 0) }, { c: '#1E9BF0', l: tr('Light'), v: fmtSleep(d?.lightMin ?? 0) }, { c: '#E040C8', l: tr('REM'), v: fmtSleep(d?.remMin ?? 0) }, { c: MC.awake, l: tr('Awake'), v: fmtSleep(d?.awakeMin ?? 0) }],
      stats: [{ v: d?.sleepMin != null ? fmtSleep(Math.round(d.sleepMin)) : '–', l: tr('Asleep') }] };
  } },
  { id: 'spo2', label: 'Blood oxygen', short: 'SpO2', icon: 'water', color: G.green, to: '/health/metric?id=spo2', build: (c) => {
    const h = helpers(c), v = h.day?.spo2;
    return { label: 'SpO2', icon: 'water', color: G.green, value: n(v, 0), unit: '%', frac: v != null ? (v - 85) / 15 : undefined, noData: v == null, status: v != null ? { text: tr(v >= 95 ? 'Normal' : 'Low'), color: v >= 95 ? G.green : G.amber } : undefined,
      series: { kind: 'bars', data: h.w7((d) => d.spo2), labels: h.wl, colors: h.w7((d) => d.spo2).map((x) => (x == null ? undefined : x >= 95 ? G.green : G.amber)) }, stats: [{ v: `${n(v)}%`, l: '' }], vital: h.vital((d) => d.spo2, 2, true, 1, 1, 100) };
  } },
  { id: 'active', label: 'Active time', icon: 'stopwatch', color: MC.exercise, to: '/health/metric?id=active', build: (c) => {
    const h = helpers(c), v = h.day?.exerciseMin;
    return { label: tr('Active time'), icon: 'stopwatch', color: MC.exercise, value: v != null ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : '–', ...goalSpec(v, c.goals.exerciseMin, (x) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`),
      noData: v == null, series: { kind: 'bars', data: h.w7((d) => d.exerciseMin), labels: h.wl, goal: c.goals.exerciseMin },
      stats: [{ v: n(h.day?.steps), l: tr('Steps') }, { v: `${n(c.toDist(h.day?.distanceM ?? 0), 1)} ${c.units.distance}`, l: tr('Distance') }, { v: `${n(Math.max(0, c.goals.exerciseMin - (v ?? 0)))} min`, l: tr('To goal') }] };
  } },
  { id: 'calories', label: 'Calories', icon: 'flame-outline', color: '#3B82F6', to: '/health/metric?id=calories', build: (c) => {
    const h = helpers(c), t = h.day?.totalKcal, a = h.day?.activeKcal;
    const rest = t != null && a != null ? Math.max(0, t - a) : undefined;
    return { label: tr('Calories'), icon: 'flame-outline', color: '#3B82F6', value: n(t), noData: t == null, sub: a != null ? `${n(a)} ${tr('active')}` : undefined, frac: t != null && a != null ? 1 - a / Math.max(1, t) : undefined,
      seg: t != null && a != null ? [{ v: rest ?? 0, color: '#3B82F6' }, { v: a, color: '#DC3A32' }] : undefined,
      series: { kind: 'stack', data: h.week.map((d) => { const x = h.byDate.get(dkey(d)); return { a: Math.max(0, (x?.totalKcal ?? 0) - (x?.activeKcal ?? 0)), b: x?.activeKcal ?? 0 }; }), colorA: '#3B82F6', colorB: '#DC3A32', labels: h.wl },
      stats: [{ v: `${n(rest)} kcal`, l: tr('Resting') }, { v: `${n(a)} kcal`, l: tr('Active') }] };
  } },
  { id: 'activeCal', label: 'Active calories', icon: 'flame', color: '#DC3A32', to: '/health/metric?id=activeCal', build: (c) => {
    const h = helpers(c), a = h.day?.activeKcal;
    return { label: tr('Active calories'), icon: 'flame', color: '#DC3A32', value: n(a), ...goalSpec(a, c.goals.moveKcal, (x) => n(x)), noData: a == null,
      series: { kind: 'bars', data: h.w7((d) => d.activeKcal), labels: h.wl, goal: c.goals.moveKcal },
      stats: [{ v: n(a), l: '' }, { v: `${n(Math.max(0, (h.day?.totalKcal ?? 0) - (a ?? 0)))} kcal`, l: tr('Resting') }, { v: n(Math.max(0, c.goals.moveKcal - (a ?? 0))), l: tr('To goal') }] };
  } },
  { id: 'resp', label: 'Respiratory rate', short: 'Respiratory', icon: 'cloud-outline', color: '#3B82F6', to: '/health/metric?id=resp', build: (c) => {
    const h = helpers(c), s = h.stat((d) => d.respRate, 0.1);
    return { label: tr('Respiratory rate'), short: tr('Respiratory'), icon: 'cloud-outline', color: '#3B82F6', value: n(h.day?.respRate, 1), unit: tr('br/min'), frac: s.frac, zones: s.zones, status: s.status, noData: h.day?.respRate == null,
      series: { kind: 'line', data: h.l30((d) => d.respRate), labels: h.span(), band: s.band }, stats: [{ v: n(h.day?.respRate), l: '' }], vital: h.vital((d) => d.respRate, 0.1, false, 1) };
  } },
  { id: 'weight', label: 'Weight', icon: 'scale-outline', color: G.green, to: '/health/metric?id=weight', build: (c) => {
    const h = helpers(c), last = [...h.upto].reverse().find((d) => d.weightKg != null), kg = last?.weightKg;
    const v = kg != null ? c.toWeight(kg) : undefined;
    const dl = h.delta30((d) => (d.weightKg != null ? c.toWeight(d.weightKg) : undefined));
    return { asOf: h.asOf(last), label: tr('Weight'), icon: 'scale-outline', color: G.green, value: n(v, 1), unit: c.units.weight, noData: v == null, sub: dl ? `${dl} ${c.units.weight} ${tr('in 30 days')}` : undefined,
      series: { kind: 'line', data: h.l30((d) => (d.weightKg != null ? c.toWeight(d.weightKg) : undefined)), labels: h.span() }, stats: [] };
  } },
  { id: 'bodyfat', label: 'Body fat', short: 'Body fat', icon: 'scale-outline', color: G.green, to: '/health/metric?id=bodyfat', build: (c) => {
    const h = helpers(c), last = [...h.upto].reverse().find((d) => d.bodyFatPct != null), v = last?.bodyFatPct;
    const zones: Zone[] = [{ to: 0.06, color: G.amber }, { to: 0.4, color: G.green }, { to: 1, color: G.red }];
    return { asOf: h.asOf(last), label: tr('Body fat'), short: tr('Body fat'), icon: 'scale-outline', color: G.green, value: n(v, 1), unit: '%', noData: v == null, status: v != null ? { text: tr(v < 25 ? 'Healthy' : 'High'), color: v < 25 ? G.green : G.red } : undefined,
      frac: v != null ? Math.min(1, v / 40) : undefined, bar: { zones, at: v != null ? Math.min(1, v / 40) : undefined }, series: { kind: 'line', data: h.l30((d) => d.bodyFatPct), labels: h.span() }, stats: [] };
  } },
  { id: 'vo2', label: 'VO₂ max', icon: 'speedometer', color: '#10B981', to: '/health/metric?id=vo2',
    // O sistema ainda não separa o VO₂ por esporte: o ajuste fica guardado para quando o dado vier separado
    settings: () => [{ id: 'sport', label: 'Sport', kind: 'choice', icon: 'fitness-outline', def: 'Any sport', options: ['Any sport', 'Running VO₂ max', 'Cycling VO₂ max'] }],
    build: (c) => {
    const h = helpers(c), r = [...h.upto].reverse().find((d) => d.vo2max != null), v = r?.vo2max;
    const zones: Zone[] = [{ to: 0.3, color: '#DC3A32' }, { to: 0.5, color: '#F6A609' }, { to: 0.7, color: '#10B981' }, { to: 0.88, color: '#0EA5E9' }, { to: 1, color: '#8B5CF6' }];
    const dl = h.delta30((d) => d.vo2max);
    return { asOf: h.asOf(r), label: tr('VO₂ max'), icon: 'speedometer', color: '#10B981', value: n(v, 1), frac: v != null ? Math.min(1, Math.max(0, (v - 20) / 50)) : undefined, zones, noData: v == null,
      status: v != null ? { text: tr(v >= 45 ? 'Good' : v >= 35 ? 'Fair' : 'Low'), color: '#10B981' } : undefined, sub: dl,
      series: { kind: 'line', data: h.l30((d) => d.vo2max), labels: h.span(), bands: v != null ? [{ from: 38, to: 60, color: '#10B981' }, { from: 30, to: 38, color: '#F6A609' }] : undefined }, stats: [{ v: dl ?? '–', l: tr('Change') }] };
  } },
  { id: 'readiness', label: 'Readiness', short: 'Readiness', icon: 'speedometer', color: MC.hrv, to: '/health/metric?id=readiness', build: (c) => {
    // Mesma Prontidão do cartão de cima (Rod, 2026-12-09): mesmo rótulo (decisão com a carga), mesmas cores, abre a mesma tela
    const h = helpers(c), r = readiness(c.days, c.sel, c.goals.sleepMin);
    const zones: Zone[] = [{ to: 0.5, color: colors.danger }, { to: 0.75, color: colors.warn }, { to: 1, color: colors.success }];
    const L = trainingLoad(c.sessions ?? [], new Date(`${c.sel}T23:59:59`).getTime());
    const sc = r?.score, col = sc == null ? colors.muted : sc >= 75 ? colors.success : sc >= 50 ? colors.warn : colors.danger;
    return { label: tr('Readiness'), short: tr('Readiness'), icon: 'speedometer', color: MC.hrv, value: n(sc), frac: sc != null ? sc / 100 : undefined, zones, noData: sc == null,
      status: sc != null ? { text: tr(ADVICE_LABEL[trainAdvice(sc, L.state)]), color: col } : undefined,
      series: { kind: 'bars', data: h.week.map((d) => { const x = readiness(c.days, dkey(d), c.goals.sleepMin); return x?.score; }), labels: h.wl },
      legend: [{ c: G.green, l: tr('HRV'), v: `${n(h.day?.hrv)} ms` }, { c: G.green, l: tr('Sleep'), v: n(h.day ? sleepScore(h.day, c.goals.sleepMin) : null) }, { c: '#6B7280', l: tr('Resting HR'), v: `${n(h.day?.restingHr)} bpm` }, { c: '#38BDF8', l: tr('Stress'), v: n(h.day ? stressOf(c.days, h.day) : undefined) }],
      stats: [{ v: n(sc), l: '' }] };
  } },
  { id: 'load', label: 'Training load', short: 'Training load', icon: 'trending-up', color: MC.exercise, to: '/health/metric?id=load', build: (c) => {
    // Séries de trabalho dos treinos do app: esta semana vs a média das 4 anteriores (core/load). Antes eram calorias ativas.
    const L = trainingLoad(c.sessions ?? [], new Date(`${c.sel}T23:59:59`).getTime());
    const zones: Zone[] = [{ to: LOAD_LOW / 2, color: MC.water }, { to: LOAD_HIGH / 2, color: STATUS_COLOR.ok }, { to: 1, color: STATUS_COLOR.warn }];
    const st = { low: ['Below normal', MC.water], ok: ['Productive', STATUS_COLOR.ok], high: ['Too big a jump', STATUS_COLOR.warn], base: ['Building baseline', MC.water] }[L.state] as [string, string];
    return { label: tr('Training load'), short: tr('Training load'), icon: 'trending-up', color: MC.exercise,
      value: L.ratio != null ? `${n(L.ratio, 1)}×` : n(L.acute), unit: L.ratio != null ? undefined : tr('sets'),
      noData: !(c.sessions ?? []).length, frac: L.ratio != null ? Math.min(1, L.ratio / 2) : undefined, zones,
      status: { text: tr(st[0]), color: st[1] }, sub: `${n(L.acute)} ${tr('sets this week')}`,
      series: (() => {
        // Barras = semanas: rótulos soltos (início da 1ª semana, do meio e "esta semana"), como 00 06 12 18 24 nos cards do dia.
        const wk = L.weeks.slice(-8), dm = (t: number) => new Date(t - 6 * 86400000).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' });
        return { kind: 'bars' as const, data: wk.map((w) => w.sets), spread: true, labels: wk.length ? [dm(wk[0].end), dm(wk[Math.floor(wk.length / 2)].end), tr('This week')] : [] };
      })(), stats: [{ v: n(L.acute), l: tr('This week') }, { v: L.chronic != null ? n(L.chronic) : '–', l: tr('Normal') }] };
  } },
  // Sem fonte de dado no aparelho (precisam de balança inteligente, medidor de pressão ou relógio compatível): aparecem em "Sem dispositivo compatível".
  // Sem fonte de dado no aparelho ainda (balança inteligente ou relógio compatível): só o modo exemplo preenche; sem dado = "Sem dados".
  { id: 'bodywater', label: 'Body water', icon: 'water-outline', color: '#0EA5E9', to: '/health/metric?id=bodywater', build: (c) => simple(c, (d) => d.waterPct, { label: tr('Body water'), icon: 'water-outline', color: '#0EA5E9', unit: '%' }, { dec: 1, lo: 45, hi: 65, kind: 'line' }) },
  { id: 'bmi', label: 'BMI', icon: 'body-outline', color: G.green, to: '/health/metric?id=bmi', build: (c) => {
    const zones = [{ to: 0.2, color: G.amber }, { to: 0.45, color: G.green }, { to: 0.7, color: G.amber }, { to: 1, color: G.red }];
    const sp = simple(c, (d) => d.bmi, { label: 'BMI', icon: 'body-outline', color: G.green }, { dec: 1, lo: 15, hi: 40, kind: 'line' });
    const v = helpers(c).day?.bmi;
    // Faixas da OMS: abaixo de 18,5 / 18,5–24,9 / 25–29,9 / 30 ou mais
    const st = v == null ? undefined : v < 18.5 ? { text: tr('Underweight'), color: G.amber } : v < 25 ? { text: tr('Normal'), color: G.green } : v < 30 ? { text: tr('Overweight'), color: G.amber } : { text: tr('Obesity'), color: G.red };
    return { ...sp, zones: undefined, bar: { zones, at: sp.frac }, status: st };
  } },
  { id: 'bmr', label: 'BMR', icon: 'flame-outline', color: '#0EA5E9', to: '/health/metric?id=bmr', build: (c) => simple(c, (d) => d.bmr, { label: 'BMR', icon: 'flame-outline', color: '#0EA5E9', unit: 'kcal' }, { lo: 1200, hi: 2400, kind: 'bars' }) },
  { id: 'muscle', label: 'Muscle', icon: 'barbell-outline', color: '#0EA5E9', to: '/health/metric?id=muscle', build: (c) => simple(c, (d) => (d.muscleKg != null ? c.toWeight(d.muscleKg) : undefined), { label: tr('Muscle'), icon: 'barbell-outline', color: '#0EA5E9', unit: c.units.weight }, { dec: 1, lo: c.toWeight(25), hi: c.toWeight(50), kind: 'line' }) },
  { id: 'bodyenergy', label: 'Body energy', icon: 'flash-outline', color: G.green, to: '/health/metric?id=bodyenergy', build: (c) => simple(c, (d) => d.bodyEnergy, { label: tr('Body energy'), icon: 'flash-outline', color: G.green, unit: '%' }, { lo: 0, hi: 100, kind: 'bars' }) },
  { id: 'hydration', label: 'Hydration', icon: 'beaker-outline', color: '#29B6F6', to: '/health/metric?id=hydration', build: (c) => simple(c, (d) => d.hydrationL, { label: tr('Hydration'), icon: 'beaker-outline', color: '#29B6F6', unit: 'L' }, { dec: 1, lo: 0, hi: 3, kind: 'bars' }) },
  { id: 'bp', label: 'Blood pressure', short: 'Blood pressure', icon: 'speedometer-outline', color: G.green, to: '/health/metric?id=bp', kinds: ['Blood pressure'],
    variantNames: ['Gauge', 'Gauge and status', 'Number', 'Wide', 'Large'], build: (c) => bpSpec(c) },
  { id: 'goals', label: 'Goals', icon: 'checkmark-done', color: G.green, to: '/health', special: 'goals', variants: 3, variantNames: ['Large rings', 'Rings and list', 'Compact'], wide: [1, 2], build: () => NO({ label: tr('Goals'), icon: 'checkmark-done', color: G.green }) },
  { id: 'day24', label: '24 Hours', icon: 'calendar-outline', color: '#1E9BF0', to: '/health', special: 'day24', variants: 1, wide: [1, 2, 3, 4], variantNames: ['Clock'], // só o relógio colorido (Rod, 2026-12-09)
    kinds: ['Sleep', 'Heart rate', 'Steps'],
    settings: () => ([
      { id: 'mode24', label: '24-hour mode', kind: 'toggle', icon: 'time-outline', def: 'off', hint: 'Show the day in a single 24-hour circle instead of a double 12-hour circle' },
      { id: 'midnightBottom', label: 'Midnight at the bottom', kind: 'toggle', icon: 'caret-down', def: 'off', requires: 'mode24', hint: 'In 24-hour mode, draw midnight at the bottom and noon at the top of the chart' },
      { id: 'yesterday', label: "Yesterday's data", kind: 'toggle', icon: 'calendar-outline', def: 'off', hint: "Show yesterday's data between the current time and midnight" },
      { id: 'yesterdayDim', label: "Show yesterday's data faded", kind: 'toggle', icon: 'moon-outline', def: 'on', requires: 'yesterday', hint: "Show yesterday's data with faded colors" },
      { id: 'nowMark', label: 'Current time indicator', kind: 'toggle', icon: 'information-circle-outline', def: 'on', hint: "Show a mark at the current time to separate yesterday's and today's data" },
      { id: 'hrMinutes', label: 'Heart rate interval', kind: 'choice', icon: 'heart-outline', def: '10 minutes', hint: 'How many minutes the chart shows as worn after each successful heart rate reading',
        options: ['1 minute', '5 minutes', '10 minutes', '15 minutes', '30 minutes'] },
    ]),
    build: () => NO({ label: tr('24 Hours'), icon: 'calendar-outline', color: '#1E9BF0' }) },
];
export const METRIC = (id: string) => METRICS.find((m) => m.id === id);

/** Faixas de pressão (classificação usual de consultório; o app não diagnostica). */
const BP_ZONES: Zone[] = [{ to: 0.43, color: G.green }, { to: 0.57, color: G.lime }, { to: 0.71, color: G.amber }, { to: 1, color: G.red }];
export const bpClass = (s: number, d: number) => (s >= 140 || d >= 90 ? { t: 'High', c: G.red } : s >= 130 || d >= 80 ? { t: 'Elevated', c: G.amber } : s >= 120 ? { t: 'Slightly elevated', c: G.lime } : { t: 'Normal', c: G.green });
function bpSpec(c: Ctx): WSpec {
  const base = { label: tr('Blood pressure'), short: tr('Blood pressure'), icon: 'speedometer-outline' as const, color: G.green, unit: 'mmHg' };
  const end = new Date(`${c.sel}T23:59:59`).getTime();
  const list = (c.bp ?? []).filter((r) => r.at <= end).sort((a, b) => a.at - b.at);
  const last = list[list.length - 1];
  if (!last) return NO({ ...base, bar: { zones: BP_ZONES } });
  const cls = bpClass(last.systolic, last.diastolic);
  const frac = Math.max(0, Math.min(1, (last.systolic - 90) / 70));
  // Média de cada dia nos últimos 14 dias (alta em vermelho, baixa em azul)
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(`${c.sel}T12:00:00`); d.setDate(d.getDate() - (13 - i)); return dkey(d); });
  const avgOf = (k: string) => { const xs = list.filter((r) => dkey(new Date(r.at)) === k); return xs.length ? { hi: mean(xs.map((x) => x.systolic)), lo: mean(xs.map((x) => x.diastolic)) } : {}; };
  const week = list.filter((r) => r.at > end - 7 * 864e5);
  const time = new Date(last.at);
  const hhmm = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
  return {
    ...base, value: n(last.systolic), value2: n(last.diastolic), valueLine: `${n(last.systolic)}/${n(last.diastolic)}`, at: hhmm,
    asOf: dkey(time) !== c.sel ? shortD(dkey(time)) : undefined, frac, marker: false,
    status: { text: tr(cls.t), color: cls.c }, bar: { zones: BP_ZONES, at: frac },
    series: { kind: 'range', data: days.map(avgOf), labels: [shortD(days[0]), shortD(days[13])], colorHi: '#E5484D', colorLo: '#3B82F6' },
    stats: week.length ? [{ v: `${n(mean(week.map((x) => x.systolic)))}/${n(mean(week.map((x) => x.diastolic)))}`, l: tr('7-day average') }] : [],
  };
}
/** Medições fictícias (2 por dia, 30 dias) para os dados de exemplo; nunca gravadas. */
export function sampleBp(now = Date.now()): BpReading[] {
  return Array.from({ length: 360 }, (_, i) => {
    const at = now - i * 12 * 3600e3 - 2 * 3600e3;
    const w = Math.sin(i * 1.7) * 5, z = Math.cos(i * 1.1) * 3;
    return { at, systolic: Math.round(119 + w), diastolic: Math.round(77 + z) };
  });
}

/** Tipos de dado (como `HealthSource.kinds`) de onde cada widget tira os números; sem entrada = todas as fontes. */
const KINDS: Record<string, string[]> = {
  stress: ['HRV', 'Resting heart rate'], hrv: ['HRV'], steps: ['Steps'], heart: ['Heart rate'], rhr: ['Resting heart rate'], sleep: ['Sleep'],
  sleepScore: ['Sleep'], spo2: ['Oxygen saturation'], resp: ['Respiratory rate'], weight: ['Weight'], bodyfat: ['Body fat'], readiness: ['Sleep', 'HRV', 'Resting heart rate'],
};
for (const m of METRICS) m.kinds ??= KINDS[m.id];
export const kindsOf = (m: string) => cardOf(m)?.kinds ?? METRIC(m)?.kinds ?? [];
export const variantCount = (m: string) => (cardOf(m) ? 1 : METRIC(m)?.variants ?? 5);
/** Ajustes do item: os comuns e os da métrica. */
export const settingsOf = (m: string, v: number): WidgetSetting[] => (cardOf(m) ? [] : [...COMMON_SETTINGS, ...(METRIC(m)?.settings?.(v) ?? [])]);
export const variantName = (m: string, v: number) => (cardOf(m) ? tr('Standard') : tr((METRIC(m)?.variantNames ?? VARIANT_NAMES)[v - 1] ?? `${tr('Variant')} ${v}`));
export const itemLabel = (m: string) => tr(cardOf(m)?.label ?? METRIC(m)?.label ?? m);
export const itemIcon = (m: string) => cardOf(m)?.icon ?? METRIC(m)?.icon ?? 'square-outline';
/** Métricas com dado de verdade no aparelho (as outras vão para "Sem dispositivo compatível"). */
export const hasDataFor = (m: MetricDef, c: Ctx) => !m.build(c).noData || m.special === 'goals' || m.special === 'day24';

/** Grade padrão da tela Hoje: os medidores principais primeiro. `has` = campo que precisa ter sido medido alguma vez. */
/**
 * Painel padrão (ordem do Rod, 2026-12-09): em pares de meia largura, todos na variação 2 (medidor + gráfico).
 * Depois dos pares, todas as outras métricas do catálogo, para a pessoa arrumar ou tirar (Metas não: o cartão Metas já está no painel). Mostra todos, com ou sem dado.
 */
export const DEFAULT_DASH: { m: string; v: number }[] = [
  ['sleep', 2], ['heart', 2],
  ['stress', 2], ['bp', 2],
  ['rhr', 2], ['hrv', 2],
  ['spo2', 2], ['resp', 2],
  ['vo2', 2], ['sleepScore', 2],
  ['steps', 2], ['distance', 2],
  ['floors', 2], ['active', 2],
  ['calories', 2], ['activeCal', 2],
  ['weight', 2], ['bodyfat', 2],
  ['load', 2],
  ['bodywater', 2], ['bmi', 2],
  ['bmr', 2], ['muscle', 2],
  ['bodyenergy', 2], ['hydration', 2],
  ['day24', 1],
].map(([m, v]) => ({ m: m as string, v: v as number }));
