/**
 * Montagem das noites (vale para Apple Saúde e Health Connect).
 * - Cada fonte (relógio, celular, app) é tratada sozinha; fontes nunca são somadas.
 * - Pedaços com até 2 h de intervalo (ou mais, se o intervalo todo cai entre 22h e 8h) são o mesmo período de sono;
 *   o período vale para o dia em que TERMINA.
 * - Em cada dia, o período mais longo é a noite; os outros são cochilos e ficam fora (quem dorme de dia é contado).
 */
import type { DayHealth, SleepSeg, SleepStageName } from './types';
import { dayKey, mins, r0 } from './time';

/** `generic` = "dormindo", sem estágio. */
export type SleepSample = { src: string; s: SleepStageName; a: number; b: number; generic?: boolean };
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
    if (!stages.length) { out.push({ src, s: 'light', a: ms(x.startTime), b: ms(x.endTime), generic: true }); continue; }
    for (const y of stages) { const s = HC_STAGE[y.stage]; if (s) out.push({ src, s, a: ms(y.startTime), b: ms(y.endTime), generic: y.stage === 2 }); }
  }
  return out;
}

/** Amostras `SleepAnalysis` do Apple Saúde ("na cama" não conta). */
export function hkSleepSamples(rows: readonly any[]): SleepSample[] {
  const out: SleepSample[] = [];
  for (const r of rows) {
    const s = HK_STAGE[r.value];
    if (s) out.push({ src: r.sourceRevision?.source?.bundleIdentifier ?? r.sourceRevision?.source?.name ?? 'x', s, a: ms(r.startDate), b: ms(r.endDate), generic: r.value === 1 });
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

/** Onde a mesma fonte tem estágios, o registro "dormindo" só preenche os buracos. */
function fillWithGeneric(samples: SleepSample[]): SleepSample[] {
  const detail = samples.filter((x) => !x.generic).sort((x, y) => x.a - y.a);
  if (!detail.length || detail.length === samples.length) return samples;
  const out = detail.slice();
  for (const g of samples) {
    if (!g.generic) continue;
    let a = g.a;
    for (const x of detail) {
      if (x.a >= g.b) break;
      if (x.b <= a) continue;
      if (x.a > a) out.push({ ...g, a, b: x.a });
      a = x.b;
    }
    if (g.b > a) out.push({ ...g, a });
  }
  return out;
}

/**
 * Até 2 h de intervalo a qualquer hora; mais que isso só se o intervalo todo cai de madrugada (22h–8h)
 * e o que veio antes já era noite (começou das 21h às 8h, ou durou 3 h ou mais), não um cochilo.
 */
function sameNight(start: number, end: number, next: number) {
  if (next - end <= SLEEP_GAP_MS) return true;
  const began = new Date(start).getHours();
  if (began >= 8 && began < 21 && end - start < 3 * 3600000) return false;
  const limit = new Date(end);
  if (limit.getHours() >= 22) limit.setDate(limit.getDate() + 1);
  else if (limit.getHours() >= 8) return false;
  limit.setHours(8, 0, 0, 0);
  return next <= limit.getTime();
}

/** Períodos de sono de UMA fonte, sem contar duas vezes pedaços que se sobrepõem. */
function periods(list: SleepSample[]): Period[] {
  const samples = fillWithGeneric(list);
  samples.sort((x, y) => x.a - y.a || y.b - x.b);
  const out: Period[] = [];
  let cur: Period | null = null;
  for (const x of samples) {
    if (cur && x.b <= cur.end) continue;
    if (!cur || !sameNight(cur.segs[0].a, cur.end, x.a)) { cur = { segs: [], end: x.a, asleep: 0, kinds: 0 }; out.push(cur); }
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
