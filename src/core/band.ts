/**
 * Dados guardados da pulseira do app (FC do histórico, de 5 em 5 min, e passos de 15 em 15 min) somados aos da origem
 * (Health Connect / Apple Health). Núcleo puro: testado em Node.
 *
 * Regra para não contar em dobro: quando os dois lados têm o mesmo dado, vale o MAIOR (passos do dia e de cada hora);
 * FC junta os pontos (são leituras, não somas) e o mínimo/máximo do dia consideram os dois lados.
 */
import { downsample, eachPoint } from './hr';
import type { DayHealth, HrPoint, Intraday } from './types';

/** `t` em ms. Passos: um intervalo da pulseira (15 min) começando em `t`. */
export type BandSeries = { hr: HrPoint[]; steps: { t: number; steps: number }[] };
export const EMPTY_BAND: BandSeries = { hr: [], steps: [] };

/** Quantos dias guardar no aparelho (a pulseira só guarda uns poucos). */
export const BAND_KEEP_DAYS = 14;

const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Junta a leitura nova à guardada: o mesmo horário fica com o valor novo; corta o que passou de `BAND_KEEP_DAYS`. */
export function mergeBandSeries(old: BandSeries, add: BandSeries, now = Date.now()): BandSeries {
  const from = now - BAND_KEEP_DAYS * 864e5;
  const hr = new Map<number, number>(), st = new Map<number, number>();
  for (const p of [...old.hr, ...add.hr]) if (p.t >= from && p.t <= now + 3600e3 && p.bpm > 0) hr.set(p.t, p.bpm);
  for (const p of [...old.steps, ...add.steps]) if (p.t >= from && p.t <= now + 3600e3 && p.steps >= 0) st.set(p.t, p.steps);
  return {
    hr: [...hr].sort((a, b) => a[0] - b[0]).map(([t, bpm]) => ({ t, bpm })),
    steps: [...st].sort((a, b) => a[0] - b[0]).map(([t, steps]) => ({ t, steps })),
  };
}

/** Passos de cada hora do dia (24 posições; 23 ou 25 h na troca do horário de verão contam pela hora do relógio). */
export function bandHourlySteps(s: BandSeries, day: string): number[] | null {
  const out = new Array(24).fill(0);
  let any = false;
  for (const p of s.steps) if (ymd(p.t) === day) { out[new Date(p.t).getHours()] += p.steps; any = true; }
  return any ? out : null;
}

/** Hora a hora, o maior dos dois lados (mesmos passos vistos pelo celular e pela pulseira não somam). */
export function maxHourly(a: number[] | null, b: number[] | null): number[] | null {
  if (!a) return b;
  if (!b) return a;
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => Math.max(a[i] ?? 0, b[i] ?? 0));
}

/** FC da pulseira dentro de [a, b]. */
export const bandHr = (s: BandSeries, a: number, b: number): HrPoint[] => s.hr.filter((p) => p.t >= a && p.t <= b);

/** Junta pontos de FC, sem repetir o mesmo instante (o da origem fica). */
export function mergeHr(a: HrPoint[], b: HrPoint[]): HrPoint[] {
  const seen = new Set(a.map((p) => p.t));
  return [...a, ...b.filter((p) => !seen.has(p.t))].sort((x, y) => x.t - y.t);
}

/** Resumo por dia do que a pulseira guardou. */
export function bandDays(s: BandSeries): Map<string, { steps?: number; avgHr?: number; minHr?: number; maxHr?: number }> {
  const m = new Map<string, { steps?: number; hr: number[] }>();
  const at = (d: string) => { let x = m.get(d); if (!x) m.set(d, (x = { hr: [] })); return x; };
  for (const p of s.steps) { const x = at(ymd(p.t)); x.steps = (x.steps ?? 0) + p.steps; }
  for (const p of s.hr) at(ymd(p.t)).hr.push(p.bpm);
  const out = new Map<string, { steps?: number; avgHr?: number; minHr?: number; maxHr?: number }>();
  for (const [d, x] of m) {
    const hr = x.hr.length ? { avgHr: Math.round(x.hr.reduce((a, b) => a + b, 0) / x.hr.length), minHr: Math.min(...x.hr), maxHr: Math.max(...x.hr) } : {};
    out.set(d, { ...(x.steps != null ? { steps: x.steps } : {}), ...hr });
  }
  return out;
}

/** Dias com a pulseira somada: passos = o maior; FC mín./máx. pelos dois lados; média da origem quando ela tem. Cria o dia se faltar. */
export function withBandDays(days: DayHealth[], s: BandSeries): DayHealth[] {
  const b = bandDays(s);
  if (!b.size) return days;
  const out = days.map((d) => {
    const x = b.get(d.date);
    if (!x) return d;
    return {
      ...d,
      ...(x.steps != null ? { steps: Math.max(d.steps ?? 0, x.steps) } : {}),
      ...(x.avgHr != null ? { avgHr: d.avgHr ?? x.avgHr, minHr: Math.min(d.minHr ?? Infinity, x.minHr!), maxHr: Math.max(d.maxHr ?? 0, x.maxHr!) } : {}),
    };
  });
  for (const [date, x] of b) if (!out.some((d) => d.date === date)) out.push({ date, ...x } as DayHealth);
  return out.sort((a, c) => (a.date < c.date ? -1 : 1));
}

/** Hoje com a pulseira: FC junta (de 5 em 5 min, como o gráfico do dia), passos por hora = o maior de cada hora. */
export function withBandToday(today: Intraday | null, s: BandSeries, day: string): Intraday | null {
  const [a, b] = [new Date(`${day}T00:00:00`).getTime(), new Date(`${day}T00:00:00`).getTime() + 864e5];
  const hr = bandHr(s, a, b), steps = bandHourlySteps(s, day);
  if (!hr.length && !steps) return today;
  const base: Intraday = today?.date === day ? today : { date: day, hr: [], stepsByHour: [] };
  return {
    ...base,
    hr: hr.length ? mergeHr(base.hr, downsample(eachPoint(hr), 5)) : base.hr,
    stepsByHour: maxHourly(base.stepsByHour.length ? base.stepsByHour : null, steps) ?? base.stepsByHour,
  };
}

/** Leitura da pulseira → pontos guardados. Passos: data + minuto do dia, na hora local. FC: segundos → ms. */
export function toBandSeries(days: { date: string; intervals: { startMinute: number; steps: number }[] }[], hr: { time: number; bpm: number }[]): BandSeries {
  return {
    steps: days.flatMap((d) => d.intervals.map((i) => ({ t: new Date(`${d.date}T00:00:00`).getTime() + i.startMinute * 60000, steps: i.steps }))),
    hr: hr.map((x) => ({ t: x.time * 1000, bpm: x.bpm })),
  };
}

export const hasBandData = (s: BandSeries) => s.hr.length > 0 || s.steps.length > 0;

/** Pulseira do app: pareada (o app sabe o nome dela) e se já há FC ou passos guardados. */
export type BandState = { paired: boolean; hasData: boolean };
/**
 * Mostra os dados de exemplo? Só no app de TESTE (`allowed`, ligado pelo app hospedeiro só em desenvolvimento), quando a
 * pessoa pediu e não há nada real: sem Apple Saúde / Health Connect e sem a pulseira do app. Rod, 14/12: o cliente final
 * nunca vê exemplo (um `sample: true` já salvo no aparelho é ignorado) e a pulseira pareada não pode ficar escondida.
 */
export const sampleShown = (s: { sample: boolean; connected: boolean }, b: BandState, allowed: boolean) =>
  allowed && s.sample && !s.connected && !b.paired && !b.hasData;
/** Parear a pulseira (ou ela já ter dados) desliga o exemplo guardado, como conectar o Health Connect já fazia. */
export const sampleOffByBand = (sample: boolean, b: BandState) => sample && (b.paired || b.hasData);
/** Tem dispositivo com dado ou pareado? Então a Saúde mostra o painel, não a tela que pede para conectar. */
export const hasDevice = (connected: boolean, days: number, b: BandState) => (connected && days > 0) || b.paired || b.hasData;

/** Hora de ler a pulseira de novo? Na mão: sempre. Sozinho: 5 min depois de ler, 1 min depois de falhar. */
export const bandDue = (x: { now: number; ok: number; failed: number; force: boolean }) => x.force || (x.now - x.ok >= 5 * 60000 && x.now - x.failed >= 60000);
