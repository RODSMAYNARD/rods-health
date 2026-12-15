import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeWorkoutHr } from '../src/core/hr';
import { GAP_MS, lines, nearest, nightHr, sampleNight, summarizeHrv, summarizeSpo2 } from '../src/core/night';
import { local } from './helpers';

const BED = local(2026, 12, 6, 2, 25);
const WAKE = local(2026, 12, 6, 11, 7);
const MIN = 60000;

test('SpO2 da noite: só leituras dentro do intervalo e plausíveis; média, mínima e máxima', () => {
  const r = summarizeSpo2([
    { t: WAKE + MIN, v: 90 }, // depois de acordar
    { t: BED + 120 * MIN, v: 96 },
    { t: BED + 60 * MIN, v: 99 },
    { t: BED + 90 * MIN, v: 0 }, // sensor sem sinal
    { t: BED - MIN, v: 91 }, // antes de deitar
  ], BED, WAKE)!;
  assert.deepEqual(r.points, [{ t: BED + 60 * MIN, v: 99 }, { t: BED + 120 * MIN, v: 96 }]);
  assert.equal(r.avg, 97.5);
  assert.equal(r.min, 96);
  assert.equal(r.max, 99);
});

test('SpO2 sem nenhuma leitura na noite: null, nunca um número inventado', () => {
  assert.equal(summarizeSpo2([{ t: WAKE + MIN, v: 98 }], BED, WAKE), null);
});

test('a linha quebra onde não há dado, em vez de atravessar o buraco', () => {
  const pts = [{ t: 0, v: 1 }, { t: 5 * MIN, v: 2 }, { t: 90 * MIN, v: 3 }, { t: 95 * MIN, v: 4 }];
  assert.deepEqual(lines(pts, 30 * MIN), [pts.slice(0, 2), pts.slice(2)]);
});

test('valor ao tocar: a leitura mais perto, e nada se ela estiver longe', () => {
  const pts = [{ t: 0, v: 50 }, { t: 10 * MIN, v: 60 }];
  assert.equal(nearest(pts, 7 * MIN, 15 * MIN)?.v, 60);
  assert.equal(nearest(pts, 60 * MIN, 15 * MIN), undefined);
});

test('noite de exemplo: fica dentro do intervalo e com valores plausíveis', () => {
  const r = sampleNight(BED, WAKE);
  assert.ok(r.hr.length > 50 && r.spo2.length > 5);
  assert.ok(r.hr.every((p) => p.t >= BED && p.t <= WAKE && p.v >= 45 && p.v <= 85));
  assert.ok(r.spo2.every((p) => p.t >= BED && p.t <= WAKE && p.v >= 94 && p.v <= 100));
});

test('SpO2 medido de hora em hora vira uma linha; um buraco de várias horas continua buraco', () => {
  const hourly = [0, 60, 120, 180].map((m) => ({ t: BED + m * MIN, v: 97 }));
  assert.equal(lines(hourly, GAP_MS.spo2).length, 1);
  assert.equal(lines([...hourly, { t: BED + 420 * MIN, v: 96 }], GAP_MS.spo2).length, 2);
});

test('FC da noite: mínima e máxima são das leituras originais, mesmo com leitura a cada segundo', () => {
  const raw = Array.from({ length: 8000 }, (_, i) => ({ t: BED + i * 1000, bpm: 60 }));
  raw[4000].bpm = 41;
  raw[6000].bpm = 120;
  const s = nightHr(summarizeWorkoutHr(raw, BED, WAKE)!, BED);
  assert.equal(s.min, 41);
  assert.equal(s.max, 120);
  assert.ok(s.points.length < 40); // a linha continua resumida em blocos de 5 min
});

test('VFC da noite: só leituras dentro do intervalo e plausíveis (5–300 ms); média, mínima e máxima', () => {
  const r = summarizeHrv([
    { t: BED - MIN, v: 40 }, { t: BED + 10 * MIN, v: 50 }, { t: BED + 20 * MIN, v: 2 }, { t: BED + 30 * MIN, v: 70 }, { t: WAKE + MIN, v: 90 },
  ], BED, WAKE);
  assert.deepEqual(r && { avg: r.avg, min: r.min, max: r.max, n: r.points.length }, { avg: 60, min: 50, max: 70, n: 2 });
  assert.equal(summarizeHrv([], BED, WAKE), null);
});

test('respiração da noite: descarta leituras impossíveis e fora da noite', async () => {
  const { summarizeResp } = await import('../src/core/night');
  const s = summarizeResp([{ t: 5, v: 14 }, { t: 6, v: 2 }, { t: 7, v: 16 }, { t: 99, v: 15 }], 0, 10);
  assert.deepEqual(s && { avg: s.avg, min: s.min, max: s.max, n: s.points.length }, { avg: 15, min: 14, max: 16, n: 2 });
  assert.equal(summarizeResp([], 0, 10), null);
});

test('mínimo da noite: média de 3 leituras e fase da noite', async () => {
  const { nightLow } = await import('../src/core/night');
  const pts = [60, 58, 54, 52, 53, 57, 50, 59, 62, 63].map((v, i) => ({ t: i * 10, v }));
  const lo = nightLow(pts, 0, 90);
  assert.equal(lo?.t, 60); assert.equal(lo?.v, 50); assert.equal(lo?.phase, 'mid'); // a leitura mais baixa de verdade, igual ao gráfico
  const late = nightLow([70, 69, 68, 66, 64, 62, 60, 56, 55, 58].map((v, i) => ({ t: i * 10, v })), 0, 90);
  assert.equal(late?.phase, 'late');
  assert.equal(nightLow([{ t: 1, v: 50 }], 0, 10), null);
});

// Sono (print do Rod, 14/12): com leituras só no fim da noite, o preenchimento saía do canto esquerdo e virava uma rampa.
import { nightShape } from '../src/core/night';

const line = (xy: [number, number][]) => `M${xy.map((p) => p.join(',')).join(' L')}`;

test('o preenchimento fecha embaixo do próprio trecho, nunca no canto do gráfico', () => {
  const s = nightShape([{ t: 90, v: 84 }, { t: 97, v: 54 }], 30, (t) => t, (v) => v, 170, line);
  assert.equal(s.length, 1);
  assert.equal(s[0].area, 'M90,84 L97,54 L97,170 L90,170 Z');
});

test('sem leitura no meio, a linha quebra; leitura solta vira ponto', () => {
  const s = nightShape([{ t: 0, v: 60 }, { t: 10, v: 62 }, { t: 100, v: 70 }], 30, (t) => t, (v) => v, 170, line);
  assert.equal(s.length, 2);
  assert.deepEqual(s[1].dot, [100, 70]);
  assert.equal(s[1].area, undefined);
});
