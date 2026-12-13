/**
 * Indicadores da Saúde num lugar só (Frente 4, aprovada pelo Rod em 13/12/2026). Puro: sem React Native.
 * Toda tela, cartão e o Coach usam estas funções, para a mesma métrica dar o mesmo número, a mesma faixa e o mesmo nome.
 * São indicadores NOSSOS, simples e explicados na tela; não são diagnóstico.
 */
import { stateOf, STRESS_STATES } from './stress';
import { priorBase, usualRange } from './detail';
import type { DayHealth, HrPoint } from './types';

type Num = (d: DayHealth) => number | undefined;
const isNum = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

// ---------- Faixa típica (H09) ----------
/** Dias anteriores usados para a média pessoal e o mínimo de dias com valor para comparar. */
export const BASE_DAYS = 14;
export const MIN_BASE = 3;

export type TypicalKey = 'restingHr' | 'hrv' | 'respRate' | 'spo2';
/** Tolerância de cada métrica em volta da SUA média (fração da média; SpO2 em pontos, com teto 100). */
export const TYPICAL: Record<TypicalKey, { f: Num; tol: number; abs?: boolean; cap?: number; dec: number }> = {
  restingHr: { f: (d) => d.restingHr, tol: 0.08, dec: 0 },
  hrv: { f: (d) => d.hrv, tol: 0.2, dec: 0 },
  respRate: { f: (d) => d.respRate, tol: 0.1, dec: 1 },
  spo2: { f: (d) => d.spo2, tol: 2, abs: true, cap: 100, dec: 0 },
};

export type Typical = { base: number; lo: number; hi: number; n: number };
/** Faixa típica de `date`: média dos 14 dias anteriores (sem o próprio dia) ± tolerância. Menos de 3 dias = undefined. */
export function typicalRange(days: readonly DayHealth[], date: string, key: TypicalKey): Typical | undefined {
  const m = TYPICAL[key];
  const prior = days.filter((d) => d.date < date).slice(-BASE_DAYS).map(m.f).filter(isNum);
  const base = priorBase(days, date, m.f, BASE_DAYS, MIN_BASE);
  if (base == null) return undefined;
  const r = usualRange(base, base, m.tol, m.abs);
  return { base, lo: r.lo, hi: Math.min(m.cap ?? Infinity, r.hi), n: prior.length };
}

/** Valor de `date` contra a faixa típica: dentro, acima ou abaixo. */
export function typicalStatus(days: readonly DayHealth[], date: string, key: TypicalKey) {
  const d = days.find((x) => x.date === date);
  const cur = d ? TYPICAL[key].f(d) : undefined;
  const t = typicalRange(days, date, key);
  if (!isNum(cur) || !t) return undefined;
  const dir: 'above' | 'below' | null = cur > t.hi ? 'above' : cur < t.lo ? 'below' : null;
  return { cur, ...t, ok: dir == null, dir, diff: cur - t.base, pct: t.base ? (cur - t.base) / t.base : 0 };
}

/** Diferença de `date` para a média dos 14 dias anteriores (setas ↑↓), com o mesmo mínimo de 3 dias. */
export function vsBase(days: readonly DayHealth[], date: string, f: Num) {
  const d = days.find((x) => x.date === date);
  const cur = d ? f(d) : undefined;
  const base = priorBase(days, date, f, BASE_DAYS, MIN_BASE);
  if (!isNum(cur) || base == null) return null;
  return { cur, base, diff: cur - base, pct: base ? (cur - base) / base : 0 };
}

// ---------- Sono ----------
/** Tempo na cama em minutos: deitar→acordar quando há os dois; senão sono + acordado. */
export function inBedMin(d: DayHealth): number | undefined {
  if (!d.sleepMin) return undefined;
  const span = d.bedtime != null && d.wakeTime != null && d.wakeTime > d.bedtime ? (d.wakeTime - d.bedtime) / 60000 : undefined;
  return span != null && span >= d.sleepMin ? span : d.sleepMin + (d.awakeMin ?? 0);
}
/** Eficiência 0-100 = tempo dormindo ÷ tempo na cama (a mesma na tela do Sono e na nota). */
export function sleepEfficiency(d: DayHealth): number | undefined {
  const bed = inBedMin(d);
  return bed && d.sleepMin ? Math.min(100, Math.round((d.sleepMin / bed) * 100)) : undefined;
}

/**
 * Nota do sono 0-100: duração (60%), profundo+REM vs 40% do sono (25%) e eficiência vs 95% (15%).
 * A duração conta de 3 h (zero) até a meta (cheia), para 5-6 h não parecerem uma noite boa.
 */
export function sleepScore(d: DayHealth | undefined, goalMin: number) {
  if (!d?.sleepMin) return null;
  const dur = clamp01((d.sleepMin - 180) / Math.max(60, goalMin - 180));
  const hasStages = (d.deepMin ?? 0) + (d.remMin ?? 0) > 0;
  const rest = hasStages ? clamp01(((d.deepMin ?? 0) + (d.remMin ?? 0)) / d.sleepMin / 0.4) : dur;
  const eff = clamp01((sleepEfficiency(d) ?? 100) / 100 / 0.95);
  return Math.round((dur * 0.6 + rest * 0.25 + eff * 0.15) * 100);
}

/** Porcentagens inteiras que somam 100 (maior resto). Total 0 = null em todas. */
export function sharePct(xs: readonly number[]): (number | null)[] {
  const total = xs.reduce((s, x) => s + x, 0);
  if (total <= 0) return xs.map(() => null);
  const raw = xs.map((x) => (x / total) * 100);
  const out = raw.map((r) => Math.floor(r));
  let left = 100 - out.reduce((s, x) => s + x, 0);
  raw.map((r, i) => ({ i, rest: r - Math.floor(r) })).sort((a, b) => b.rest - a.rest).forEach(({ i }) => { if (left > 0) { out[i] += 1; left -= 1; } });
  return out;
}

/**
 * Parte de cada estágio (0..1, com o % inteiro): profundo, leve e REM sobre o tempo DORMINDO (somam 100%);
 * acordado sobre o tempo NA CAMA. As faixas típicas usam a mesma base.
 */
export function stageShares(d: DayHealth) {
  const deep = d.deepMin ?? 0, light = d.lightMin ?? 0, rem = d.remMin ?? 0, awake = d.awakeMin ?? 0;
  const asleep = deep + light + rem;
  const [pDeep, pLight, pRem] = sharePct([deep, light, rem]);
  const bed = asleep + awake;
  return {
    deep: { min: deep, share: asleep ? deep / asleep : 0, pct: pDeep ?? 0 },
    light: { min: light, share: asleep ? light / asleep : 0, pct: pLight ?? 0 },
    rem: { min: rem, share: asleep ? rem / asleep : 0, pct: pRem ?? 0 },
    awake: { min: awake, share: bed ? awake / bed : 0, pct: bed ? Math.round((awake / bed) * 100) : 0 },
  };
}

// ---------- Prontidão (H11) ----------
export type ReadinessPart = { key: 'sleep' | 'hrv' | 'rhr'; w: number; score: number };
export type ReadinessInfo = {
  /** null = sem nota (sem dado no dia, ou ainda formando a base). */
  score: number | null;
  label?: 'Ready to push' | 'Train normally' | 'Take it easy';
  parts: ReadinessPart[];
  /** Partes que faltaram (saíram da conta). */
  missing: ReadinessPart['key'][];
  /** Formando a base: o aparelho mede VFC/FC em repouso, mas há menos de 3 noites nos 14 dias anteriores. */
  pending?: { have: number; need: number };
  today?: DayHealth; hrvBase?: number; rhrBase?: number;
};
export const READINESS_WEIGHTS = { sleep: 0.45, hrv: 0.35, rhr: 0.2 } as const;
export const readinessLabel = (s: number) => (s >= 75 ? 'Ready to push' : s >= 50 ? 'Train normally' : 'Take it easy') as NonNullable<ReadinessInfo['label']>;

/**
 * Prontidão 0-100 de `date`: sono da noite (45%), VFC (35%) e FC em repouso (20%), estas contra a média dos 14 dias
 * anteriores (mínimo 3 dias). A parte sem dado ou sem base sai da conta. Com VFC ou FC no dia mas sem base em nenhuma,
 * não há nota: "formando a base".
 */
export function readinessInfo(days: readonly DayHealth[], date: string, goalMin: number): ReadinessInfo {
  const today = days.find((d) => d.date === date);
  if (!today) return { score: null, parts: [], missing: ['sleep', 'hrv', 'rhr'] };
  const parts: ReadinessPart[] = [];
  const missing: ReadinessPart['key'][] = [];
  const ss = sleepScore(today, goalMin);
  if (ss != null) parts.push({ key: 'sleep', w: READINESS_WEIGHTS.sleep, score: ss }); else missing.push('sleep');
  const bh = priorBase(days, date, (d) => d.hrv, BASE_DAYS, MIN_BASE);
  if (isNum(today.hrv) && today.hrv > 0 && bh) parts.push({ key: 'hrv', w: READINESS_WEIGHTS.hrv, score: Math.round(clamp01(0.5 + (today.hrv - bh) / bh) * 100) });
  else missing.push('hrv');
  const br = priorBase(days, date, (d) => d.restingHr, BASE_DAYS, MIN_BASE);
  if (isNum(today.restingHr) && today.restingHr > 0 && br) parts.push({ key: 'rhr', w: READINESS_WEIGHTS.rhr, score: Math.round(clamp01(0.5 - ((today.restingHr - br) / br) * 5) * 100) });
  else missing.push('rhr');
  const vitalsToday = isNum(today.hrv) || isNum(today.restingHr);
  const hasVitalPart = parts.some((p) => p.key !== 'sleep');
  if (vitalsToday && !hasVitalPart) {
    const prior = days.filter((d) => d.date < date).slice(-BASE_DAYS);
    const have = Math.max(prior.filter((d) => isNum(d.hrv)).length, prior.filter((d) => isNum(d.restingHr)).length);
    return { score: null, parts, missing, pending: { have: Math.min(have, MIN_BASE - 1), need: MIN_BASE }, today, hrvBase: bh, rhrBase: br };
  }
  if (!parts.length) return { score: null, parts, missing, today };
  const w = parts.reduce((s, p) => s + p.w, 0);
  const score = Math.round(parts.reduce((s, p) => s + p.w * p.score, 0) / w);
  return { score, label: readinessLabel(score), parts, missing, today, hrvBase: bh, rhrBase: br };
}

// ---------- Estresse estimado (H12) ----------
/**
 * Estimativa 1-100 quando o relógio não mede estresse: 50 = um dia igual à sua média dos 14 dias anteriores.
 * VFC abaixo e FC em repouso acima da média sobem o número; na borda da faixa típica dá 65 (Moderado), no dobro 80 (Alto).
 * Mesma escala e estados do estresse do relógio (`STRESS_STATES`). Precisa de 3 noites com VFC.
 */
export function stressEstimate(days: readonly DayHealth[], d: DayHealth): number | undefined {
  const hb = priorBase(days, d.date, (x) => x.hrv, BASE_DAYS, MIN_BASE);
  if (!isNum(d.hrv) || hb == null || hb <= 0) return undefined;
  const zh = (hb - d.hrv) / (hb * TYPICAL.hrv.tol);
  const rb = priorBase(days, d.date, (x) => x.restingHr, BASE_DAYS, MIN_BASE);
  const zr = isNum(d.restingHr) && rb ? (d.restingHr - rb) / (rb * TYPICAL.restingHr.tol) : undefined;
  const z = zr == null ? zh : 0.6 * zh + 0.4 * zr;
  return Math.round(Math.max(1, Math.min(100, 50 + 15 * z)));
}
/** Estado (rótulo e cor) de um valor de estresse, igual para o relógio e a estimativa. */
export function stressState(v: number) {
  const i = stateOf(Math.max(1, v)) ?? 0;
  return STRESS_STATES[i];
}

// ---------- Zonas de FC (H12) ----------
export const DEFAULT_MAX_HR = 190;
/** FC máxima estimada (Tanaka: 208 − 0,7 × idade). Sem idade válida = 190. */
export function maxHrFor(age: number | null | undefined): number {
  return age != null && age >= 10 && age <= 100 ? Math.round(208 - 0.7 * age) : DEFAULT_MAX_HR;
}
export const HR_ZONES = [
  { id: 1, name: 'Very light', from: 0.5, to: 0.6 }, { id: 2, name: 'Light', from: 0.6, to: 0.7 },
  { id: 3, name: 'Moderate', from: 0.7, to: 0.8 }, { id: 4, name: 'Hard', from: 0.8, to: 0.9 }, { id: 5, name: 'Maximum', from: 0.9, to: 2 },
] as const;
/** Intervalo máximo que uma leitura representa (relógio fora do pulso não conta como tempo na zona). */
export const MAX_GAP_MS = 10 * 60000;
/**
 * Minutos em cada zona pelo intervalo REAL entre as leituras (vale para médias de 5 min e para batimentos de 1 s).
 * Cada leitura vale até a próxima (no máximo 10 min); a última vale o intervalo anterior.
 */
export function hrZones(points: readonly HrPoint[], maxHr: number) {
  const pts = [...points].sort((a, b) => a.t - b.t);
  const ms = HR_ZONES.map(() => 0);
  pts.forEach((p, i) => {
    const gap = i < pts.length - 1 ? pts[i + 1].t - p.t : i > 0 ? p.t - pts[i - 1].t : 5 * 60000;
    const z = HR_ZONES.findIndex((x) => p.bpm >= x.from * maxHr && p.bpm < x.to * maxHr);
    if (z >= 0) ms[z] += Math.min(MAX_GAP_MS, Math.max(0, gap));
  });
  return HR_ZONES.map((z, i) => ({ ...z, min: Math.round(ms[i] / 60000) }));
}

// ---------- VFC da noite (H12) ----------
/**
 * VFC de cada dia = média das leituras DURANTE o sono (deitar→acordar da noite que terminou no dia).
 * Dia sem noite registrada fica com a média das leituras do dia. Leituras sem dia e sem noite não entram.
 */
export function hrvByNight(points: readonly { t: number; v: number }[], nights: readonly Pick<DayHealth, 'date' | 'bedtime' | 'wakeTime'>[], keyOf: (t: number) => string) {
  const out = new Map<string, number[]>();
  const used = new Set<number>();
  for (const n of nights) {
    if (n.bedtime == null || n.wakeTime == null || n.wakeTime <= n.bedtime) continue;
    const xs: number[] = [];
    points.forEach((p, i) => { if (p.t >= n.bedtime! && p.t <= n.wakeTime! && isFinite(p.v)) { xs.push(p.v); used.add(i); } });
    if (xs.length) out.set(n.date, xs);
  }
  const byDay = new Map<string, number[]>();
  points.forEach((p, i) => { if (!used.has(i) && isFinite(p.v)) { const k = keyOf(p.t); (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(p.v); } });
  for (const [k, xs] of byDay) if (!out.has(k)) out.set(k, xs);
  return new Map([...out].map(([k, xs]) => [k, Math.round(xs.reduce((s, x) => s + x, 0) / xs.length)] as const));
}

// ---------- Arredondamento (H13) ----------
/** % da meta, sempre para baixo (99,6% = 99%): a meta só aparece batida quando foi batida. */
export const pctOfGoal = (v: number | null | undefined, goal: number) => (v == null ? null : Math.floor((v * 100) / Math.max(1, goal) + 1e-9));
