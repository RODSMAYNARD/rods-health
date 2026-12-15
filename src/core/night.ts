/** Sinais ao longo de uma noite (curvas sobre o hipnograma). Puro: sem leitura nativa. */
import { downsample, eachPoint } from './hr';
import type { WorkoutHr } from './types';

export type Point = { t: number; v: number };
export type Series = { avg: number; min: number; max: number; points: Point[] };

/** FC da noite: média, mínima e máxima vêm do resumo das leituras originais; só a linha é resumida em blocos de 5 min. */
export function nightHr(s: WorkoutHr, startMs: number): Series {
  const points = downsample(eachPoint(s.points), 5).map((p) => ({ t: Math.max(startMs, p.t), v: p.bpm }));
  return { avg: s.avg, min: s.min, max: s.max, points };
}

/** Maior intervalo ainda ligado por linha. A pulseira mede SpO2 de hora em hora. */
export const GAP_MS = { hr: 30 * 60000, spo2: 90 * 60000 };

/** Oxigenação durante a noite. Fora de 70–100% é leitura sem sinal. null = nenhuma leitura no intervalo. */
export function summarizeSpo2(points: readonly Point[], startMs: number, endMs: number): Series | null {
  const ps = points.filter((p) => p.t >= startMs && p.t <= endMs && p.v >= 70 && p.v <= 100).sort((a, b) => a.t - b.t);
  if (!ps.length) return null;
  let sum = 0, min = Infinity, max = -Infinity;
  for (const p of ps) {
    sum += p.v;
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
  }
  return { avg: Math.round((sum / ps.length) * 10) / 10, min, max, points: ps };
}

/** Separa em trechos contínuos: intervalo maior que `maxGapMs` vira buraco no gráfico. */
export function lines(points: readonly Point[], maxGapMs: number): Point[][] {
  const out: Point[][] = [];
  for (const p of points) {
    const cur = out[out.length - 1];
    if (cur && p.t - cur[cur.length - 1].t <= maxGapMs) cur.push(p);
    else out.push([p]);
  }
  return out;
}

/** Leitura mais perto de `t`, se estiver a até `maxGapMs`. */
export function nearest(points: readonly Point[], t: number, maxGapMs: number): Point | undefined {
  let best: Point | undefined;
  for (const p of points) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
  return best && Math.abs(best.t - t) <= maxGapMs ? best : undefined;
}

/** Noite fictícia (só no modo de dados de exemplo, sempre com a faixa MOCK). Mesma entrada, mesma curva. */
/** VFC da noite (ms). Fora de 5–300 ms é leitura sem sinal. null = nenhuma leitura no intervalo. */
export function summarizeHrv(points: readonly Point[], startMs: number, endMs: number): Series | null {
  const ps = points.filter((p) => p.t >= startMs && p.t <= endMs && p.v >= 5 && p.v <= 300).sort((a, b) => a.t - b.t);
  if (!ps.length) return null;
  const vs = ps.map((p) => p.v);
  return { avg: Math.round(vs.reduce((s, x) => s + x, 0) / vs.length), min: Math.min(...vs), max: Math.max(...vs), points: ps };
}

/** Leituras de respiração da noite (respirações/min), descartando valores impossíveis (fora de 4–60). */
export function summarizeResp(points: readonly Point[], startMs: number, endMs: number): Series | null {
  const ps = points.filter((p) => p.t >= startMs && p.t <= endMs && p.v >= 4 && p.v <= 60).sort((a, b) => a.t - b.t);
  if (!ps.length) return null;
  const vs = ps.map((p) => p.v);
  return { avg: Math.round((vs.reduce((s, x) => s + x, 0) / vs.length) * 10) / 10, min: Math.min(...vs), max: Math.max(...vs), points: ps };
}

export function sampleNight(startMs: number, endMs: number): { hr: Point[]; spo2: Point[]; hrv: Point[]; resp: Point[] } {
  const hr: Point[] = [], spo2: Point[] = [], hrv: Point[] = [], resp: Point[] = [];
  for (let t = startMs, i = 0; t <= endMs; t += 10 * 60000, i++) resp.push({ t, v: Math.round((14.5 + 1.6 * Math.sin(i / 4) + 0.6 * Math.sin(i / 1.3)) * 10) / 10 });
  for (let t = startMs, i = 0; t <= endMs; t += 15 * 60000, i++) hrv.push({ t, v: Math.round(48 + 10 * Math.sin(i / 5) + 5 * Math.sin(i / 1.7) + i * 0.3) });
  for (let t = startMs, i = 0; t <= endMs; t += 5 * 60000, i++) hr.push({ t, v: Math.round(60 + 6 * Math.sin(i / 7) + 4 * Math.sin(i / 2.3)) });
  for (let t = startMs, i = 0; t <= endMs; t += 30 * 60000, i++) spo2.push({ t, v: Math.round(97.5 + 1.4 * Math.sin(i / 2)) });
  return { hr, spo2, hrv, resp };
}

/** Métricas de atividade que têm soma por hora no Apple Saúde / Health Connect. */
export type HourlyKind = 'steps' | 'distance' | 'calories' | 'activeCal' | 'floors' | 'exercise';

/** Exemplo: espalha o total do dia pelas horas acordadas (picos de manhã, almoço e fim de tarde); hoje só até a hora atual. */
export function sampleHourly(total: number, untilHour = 23): number[] {
  // Antes das 7 h (madrugada de hoje): o pouco que já houve cai igual nas horas que passaram
  if (untilHour < 7) return Array.from({ length: 24 }, (_, h) => (h <= untilHour ? Math.round(total / (untilHour + 1)) : 0));
  const w: number[] = Array.from({ length: 24 }, (_, h) => (h < 7 || h > untilHour ? 0 : h === 8 || h === 12 || h === 18 ? 3 : h === 7 || h === 13 || h === 19 ? 2 : 1));
  const sw = w.reduce((a, b) => a + b, 0) || 1;
  return w.map((x) => Math.round((total * x) / sw));
}

/**
 * Mínimo da FC na noite e quando ele aconteceu: a leitura real mais baixa (o mesmo "Mais baixo" do gráfico,
 * e a bolinha fica em cima da linha). Precisa de ao menos 3 leituras.
 * `phase`: early = na 1ª metade da noite (recuperação boa); mid = até 2/3; late = no último terço
 * (comum com álcool, refeição ou treino tarde, estresse). Indicador nosso, não diagnóstico.
 */
export function nightLow(points: readonly Point[], startMs: number, endMs: number): { t: number; v: number; phase: 'early' | 'mid' | 'late' } | null {
  const ps = points.filter((p) => p.t >= startMs && p.t <= endMs).sort((a, b) => a.t - b.t);
  if (ps.length < 3 || endMs <= startMs) return null;
  const best = ps.reduce((m, p) => (p.v < m.v ? p : m), ps[0]);
  const f = (best.t - startMs) / (endMs - startMs);
  return { t: best.t, v: Math.round(best.v), phase: f <= 0.5 ? 'early' : f <= 2 / 3 ? 'mid' : 'late' };
}

/** Soma por hora local (24 valores) das leituras do dia [início, fim): a hora repetida ao voltar o relógio soma, não sobrescreve. */
export function bucketHours(rows: readonly { t: number; v: number }[], startMs: number, endMs: number): number[] {
  const out = new Array<number>(24).fill(0);
  for (const r of rows) if (r.t >= startMs && r.t < endMs && isFinite(r.v)) out[new Date(r.t).getHours()] += r.v;
  return out;
}

/** Desenho de cada trecho contínuo: linha e área (fechada embaixo dele mesmo), ou um ponto quando a leitura está sozinha. */
export function nightShape(points: readonly Point[], maxGapMs: number, X: (t: number) => number, Y: (v: number) => number, bottom: number,
  draw: (xy: [number, number][]) => string): { line?: string; area?: string; dot?: [number, number] }[] {
  return lines(points, maxGapMs).map((run) => {
    const xy = run.map((p) => [X(p.t), Y(p.v)] as [number, number]);
    if (xy.length < 2) return { dot: xy[0] };
    const d = draw(xy);
    return { line: d, area: `${d} L${xy[xy.length - 1][0]},${bottom} L${xy[0][0]},${bottom} Z` };
  });
}
