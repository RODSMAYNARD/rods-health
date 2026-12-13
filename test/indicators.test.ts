import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hrZones, hrvByNight, inBedMin, maxHrFor, pctOfGoal, readinessInfo, sleepEfficiency, sleepScore, stageShares,
  stressEstimate, stressState, typicalRange, typicalStatus, vsBase,
} from '../src/core/indicators';
import type { DayHealth } from '../src/core/types';
import { local } from './helpers';

const key = (i: number) => `2026-12-${String(i).padStart(2, '0')}`;
const days = (n: number, f: (i: number) => Partial<DayHealth>): DayHealth[] => Array.from({ length: n }, (_, i) => ({ date: key(i + 1), ...f(i + 1) }));

test('faixa típica: média dos 14 dias ANTERIORES ± tolerância, com mínimo de 3 dias', () => {
  const ds = days(20, (i) => ({ restingHr: i <= 5 ? 100 : 50 }));
  const t = typicalRange(ds, key(20), 'restingHr')!;
  assert.equal(t.n, 14); // dias 6 a 19, sem o próprio dia 20
  assert.equal(t.base, 50);
  assert.equal(t.lo, 46); assert.equal(t.hi, 54); // ±8%
  assert.equal(typicalRange(ds, key(3), 'restingHr'), undefined); // só 2 dias antes
  assert.ok(typicalRange(ds, key(4), 'restingHr'));
});

test('faixa típica: VFC ±20%, respiração ±10%, SpO2 ±2 pontos com teto 100', () => {
  const ds = days(5, () => ({ hrv: 50, respRate: 15, spo2: 99 }));
  assert.deepEqual([typicalRange(ds, key(5), 'hrv')!.lo, typicalRange(ds, key(5), 'hrv')!.hi], [40, 60]);
  const r = typicalRange(ds, key(5), 'respRate')!;
  assert.ok(Math.abs(r.lo - 13.5) < 1e-9 && Math.abs(r.hi - 16.5) < 1e-9);
  assert.deepEqual([typicalRange(ds, key(5), 'spo2')!.lo, typicalRange(ds, key(5), 'spo2')!.hi], [97, 100]);
});

test('status pela faixa: borda conta como dentro', () => {
  const ds = [...days(4, () => ({ restingHr: 50 })), { date: key(5), restingHr: 54 }];
  assert.equal(typicalStatus(ds, key(5), 'restingHr')!.ok, true);
  ds[4].restingHr = 55;
  assert.equal(typicalStatus(ds, key(5), 'restingHr')!.dir, 'above');
  assert.equal(vsBase(days(2, () => ({ restingHr: 50 })), key(2), (d) => d.restingHr), null); // 1 dia antes não basta
});

test('eficiência = dormindo ÷ na cama; a nota do sono usa a mesma', () => {
  const d: DayHealth = { date: key(1), sleepMin: 430, awakeMin: 25, deepMin: 72, lightMin: 236, remMin: 122, bedtime: local(2026, 12, 1, 0, 0), wakeTime: local(2026, 12, 1, 7, 35) };
  assert.equal(inBedMin(d), 455);
  assert.equal(sleepEfficiency(d), 95);
  // sem horários: dormindo + acordado
  assert.equal(inBedMin({ date: 'x', sleepMin: 400, awakeMin: 20 }), 420);
  assert.equal(sleepScore(d, 480), 90); // 0,6 × 0,83 + 0,25 + 0,15
});

test('estágios: profundo, leve e REM sobre o tempo dormindo (somam 100); acordado sobre o tempo na cama', () => {
  const s = stageShares({ date: key(1), sleepMin: 430, deepMin: 72, lightMin: 236, remMin: 122, awakeMin: 25 });
  assert.deepEqual([s.deep.pct, s.light.pct, s.rem.pct], [17, 55, 28]);
  assert.equal(s.deep.pct + s.light.pct + s.rem.pct, 100);
  assert.equal(s.awake.pct, 5);
});

test('prontidão: sem 3 noites de base para VFC e FC, não há nota (formando a base)', () => {
  const ds = days(3, () => ({ sleepMin: 450, hrv: 50, restingHr: 55 }));
  const r = readinessInfo(ds, key(3), 480);
  assert.equal(r.score, null);
  assert.deepEqual(r.pending, { have: 2, need: 3 });
});

test('prontidão: com base, pesa sono 45%, VFC 35% e FC 20% e devolve as partes', () => {
  const ds = days(4, () => ({ sleepMin: 480, hrv: 50, restingHr: 55, awakeMin: 0 }));
  const r = readinessInfo(ds, key(4), 480);
  assert.deepEqual(r.parts.map((p) => [p.key, p.score]), [['sleep', 100], ['hrv', 50], ['rhr', 50]]);
  assert.equal(r.score, Math.round(0.45 * 100 + 0.35 * 50 + 0.2 * 50));
  assert.equal(r.label, 'Train normally'); // 73
});

test('prontidão: aparelho sem VFC/FC = nota só do sono, com as partes que faltaram', () => {
  const r = readinessInfo(days(1, () => ({ sleepMin: 480 })), key(1), 480);
  assert.equal(r.score, 100);
  assert.deepEqual(r.missing, ['hrv', 'rhr']);
  assert.equal(r.pending, undefined);
});

test('prontidão: a meta de sono muda a nota (o Coach tem que passar a mesma meta)', () => {
  const ds = days(1, () => ({ sleepMin: 420 }));
  assert.ok(readinessInfo(ds, key(1), 420).score! > readinessInfo(ds, key(1), 540).score!);
});

test('estresse estimado: 50 na média, 65 na borda da faixa, mesma escala do relógio', () => {
  const base = days(5, () => ({ hrv: 50, restingHr: 50 }));
  assert.equal(stressEstimate(base, { date: key(6), hrv: 50, restingHr: 50 }), 50);
  assert.equal(stressEstimate(base, { date: key(6), hrv: 40, restingHr: 54 }), 65);
  assert.equal(stressEstimate(base, { date: key(6), hrv: 30, restingHr: 58 }), 80);
  assert.equal(stressState(65).label, 'Moderate stress');
  assert.equal(stressState(29).label, 'Relaxed');
  assert.equal(stressState(30).label, 'Mild');
  assert.equal(stressEstimate(days(2, () => ({ hrv: 50 })), { date: key(3), hrv: 40 }), undefined); // 2 noites não bastam
});

test('FC máxima por 208 − 0,7 × idade; sem idade, 190', () => {
  assert.equal(maxHrFor(37), 182);
  assert.equal(maxHrFor(null), 190);
  assert.equal(maxHrFor(5), 190);
});

test('zonas: conta o intervalo real entre leituras (1 s ou 5 min) e ignora buracos de mais de 10 min', () => {
  const t0 = local(2026, 12, 1, 10);
  const perSecond = Array.from({ length: 600 }, (_, i) => ({ t: t0 + i * 1000, bpm: 150 }));
  const z = hrZones(perSecond, 190); // 150/190 = 79% → zona 3
  assert.equal(z[2].min, 10);
  const fiveMin = [0, 1, 2].map((i) => ({ t: t0 + i * 300000, bpm: 100 }));
  assert.equal(hrZones(fiveMin, 190)[0].min, 15);
  const gap = [{ t: t0, bpm: 100 }, { t: t0 + 3600000, bpm: 100 }];
  assert.equal(hrZones(gap, 190)[0].min, 20); // 10 + 10, não 60
});

test('VFC do dia = leituras da noite; sem noite, as do dia', () => {
  const k = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const pts = [
    { t: local(2026, 12, 1, 23, 30), v: 40 }, { t: local(2026, 12, 2, 3), v: 60 }, // noite que termina no dia 2
    { t: local(2026, 12, 2, 15), v: 20 }, // de dia: não entra no dia 2
    { t: local(2026, 12, 3, 15), v: 30 }, // dia 3 sem noite registrada
  ];
  const m = hrvByNight(pts, [{ date: '2026-12-02', bedtime: local(2026, 12, 1, 23), wakeTime: local(2026, 12, 2, 7) }], k);
  assert.equal(m.get('2026-12-02'), 50);
  assert.equal(m.get('2026-12-03'), 30);
  assert.equal(m.get('2026-12-01'), undefined);
});

test('% da meta sempre para baixo', () => {
  assert.equal(pctOfGoal(5699, 10000), 56);
  assert.equal(pctOfGoal(9996, 10000), 99);
  assert.equal(pctOfGoal(null, 10000), null);
});
