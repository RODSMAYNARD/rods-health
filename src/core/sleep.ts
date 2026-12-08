/**
 * Montagem das noites (vale para Apple Saúde e Health Connect).
 * - Cada fonte (relógio, celular, app) é tratada sozinha; fontes nunca são somadas.
 * - Pedaços com até 2 h de intervalo são o mesmo período de sono; o período vale para o dia em que TERMINA.
 * - Em cada dia, o período mais longo é a noite; os outros são cochilos e ficam fora (quem dorme de dia é contado).
 */
import type { DayHealth, SleepSeg, SleepStageName } from './types';
import { dayKey, mins, r0 } from './time';

export type SleepSample = { src: string; s: SleepStageName; a: number; b: number };
export const SLEEP_GAP_MS = 2 * 3600000;
/** Lê o sono a partir de um dia antes, para a 1ª noite da janela vir inteira. */
export const SLEEP_PAD_MS = 24 * 3600000;

const HC_STAGE: Record<number, SleepStageName | null> = { 1: 'awake', 2: 'light', 3: 'awake', 4: 'light', 5: 'deep', 6: 'rem', 7: 'awake', 0: null };
const HK_STAGE: Record<number, SleepStageName | null> = { 0: null, 1: 'light', 2: 'awake', 3: 'light', 4: 'deep', 5: 'rem' };
const ms = (x: string | number | Date) => new Date(x).getTime();

/** Sessões do Health Connect. Sem estágios, a sessão inteira conta como "leve" (dormindo sem detalhe). */
export function hcSleepSamples(sessions: readonly any[]): SleepSample[] {
  const out: SleepSample[] = [];
  for (const x of sessions) {
    const src: string = x.metadata?.dataOrigin ?? 'x';
    const stages: any[] = x.stages ?? [];
    if (!stages.length) { out.push({ src, s: 'light', a: ms(x.startTime), b: ms(x.endTime) }); continue; }
    for (const y of stages) { const s = HC_STAGE[y.stage]; if (s) out.push({ src, s, a: ms(y.startTime), b: ms(y.endTime) }); }
  }
  return out;
}

/** Amostras `SleepAnalysis` do Apple Saúde ("na cama" não conta). */
export function hkSleepSamples(rows: readonly any[]): SleepSample[] {
  const out: SleepSample[] = [];
  for (const r of rows) {
    const s = HK_STAGE[r.value];
    if (s) out.push({ src: r.sourceRevision?.source?.bundleIdentifier ?? r.sourceRevision?.source?.name ?? 'x', s, a: ms(r.startDate), b: ms(r.endDate) });
  }
  return out;
}

/** Resumo da noite a partir dos pedaços. */
export function applySleep(d: DayHealth, segs: SleepSeg[], keepStages: boolean) {
  if (!segs.length) return;
  segs.sort((x, y) => x.a - y.a);
  const by = (s: SleepStageName) => segs.reduce((m, x) => (x.s === s ? m + mins(x.a, x.b) : m), 0);
  d.deepMin = r0(by('deep')); d.remMin = r0(by('rem')); d.lightMin = r0(by('light')); d.awakeMin = r0(by('awake'));
  d.sleepMin = r0((d.deepMin ?? 0) + (d.remMin ?? 0) + (d.lightMin ?? 0));
  d.bedtime = segs[0].a; d.wakeTime = segs.reduce((m, x) => Math.max(m, x.b), 0);
  if (keepStages) d.stages = segs;
}

type Period = { segs: SleepSeg[]; end: number; asleep: number; kinds: number };

/** Períodos de sono de UMA fonte, sem contar duas vezes pedaços que se sobrepõem. */
function periods(samples: SleepSample[]): Period[] {
  samples.sort((x, y) => x.a - y.a || y.b - x.b);
  const out: Period[] = [];
  let cur: Period | null = null;
  for (const x of samples) {
    if (cur && x.b <= cur.end) continue;
    if (!cur || x.a - cur.end > SLEEP_GAP_MS) { cur = { segs: [], end: x.a, asleep: 0, kinds: 0 }; out.push(cur); }
    const a = Math.max(x.a, cur.end);
    cur.segs.push({ s: x.s, a, b: x.b });
    cur.end = x.b;
    if (x.s !== 'awake') cur.asleep += x.b - a;
  }
  for (const p of out) p.kinds = new Set(p.segs.map((x) => x.s)).size;
  return out.filter((p) => p.asleep > 0);
}

/** Um dia por noite, só para noites que terminam entre `firstDay` e `lastDay`. */
export function sleepDays(samples: readonly SleepSample[], o: { firstDay: string; lastDay: string; stagesFrom: string }): DayHealth[] {
  const bySrc = new Map<string, SleepSample[]>();
  for (const x of samples) {
    if (!(x.b > x.a)) continue;
    const list = bySrc.get(x.src);
    if (list) list.push(x); else bySrc.set(x.src, [x]);
  }
  const best = new Map<string, Period>();
  // fontes em ordem fixa: no empate total a resposta não depende da ordem de leitura
  for (const src of [...bySrc.keys()].sort()) {
    for (const p of periods(bySrc.get(src)!)) {
      const k = dayKey(new Date(p.end));
      const cur = best.get(k);
      const wins = !cur || p.asleep > cur.asleep || (p.asleep === cur.asleep && (p.kinds > cur.kinds || (p.kinds === cur.kinds && p.end > cur.end)));
      if (wins) best.set(k, p);
    }
  }
  const out: DayHealth[] = [];
  for (const [date, p] of best) {
    if (date < o.firstDay || date > o.lastDay) continue;
    const d: DayHealth = { date };
    applySleep(d, p.segs, date >= o.stagesFrom);
    out.push(d);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
