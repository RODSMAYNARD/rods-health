import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandHourlySteps, maxHourly, mergeBandSeries, mergeHr, toBandSeries, withBandDays, withBandToday, type BandSeries } from '../src/core/band';
import { buildHeartSamples } from '../src/band/device/qc/parsers';

const at = (day: string, hh: number, mm = 0) => new Date(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`).getTime();
const NOW = at('2026-12-13', 20);

test('pulseira: leitura nova junta à guardada, sem repetir horário e cortando o que passou de 14 dias', () => {
  const old: BandSeries = { hr: [{ t: at('2026-11-20', 8), bpm: 70 }, { t: at('2026-12-13', 8), bpm: 60 }], steps: [{ t: at('2026-12-13', 8), steps: 100 }] };
  const add: BandSeries = { hr: [{ t: at('2026-12-13', 8), bpm: 62 }, { t: at('2026-12-13', 9), bpm: 80 }], steps: [{ t: at('2026-12-13', 8), steps: 150 }] };
  const m = mergeBandSeries(old, add, NOW);
  assert.deepEqual(m.hr, [{ t: at('2026-12-13', 8), bpm: 62 }, { t: at('2026-12-13', 9), bpm: 80 }]);
  assert.deepEqual(m.steps, [{ t: at('2026-12-13', 8), steps: 150 }]);
});

test('pulseira: passos de 15 em 15 min viram passos por hora do dia', () => {
  const s: BandSeries = { hr: [], steps: [
    { t: at('2026-12-13', 8, 0), steps: 100 }, { t: at('2026-12-13', 8, 45), steps: 50 }, { t: at('2026-12-13', 14, 15), steps: 30 }, { t: at('2026-12-12', 8), steps: 999 },
  ] };
  const h = bandHourlySteps(s, '2026-12-13')!;
  assert.equal(h[8], 150);
  assert.equal(h[14], 30);
  assert.equal(h.reduce((a, b) => a + b, 0), 180);
  assert.equal(bandHourlySteps(s, '2026-12-10'), null);
});

test('pulseira: hora a hora vale o maior lado (o mesmo passo no celular e na pulseira não soma)', () => {
  assert.deepEqual(maxHourly([10, 0, 50], [5, 20, 60]), [10, 20, 60]);
  assert.deepEqual(maxHourly(null, [1, 2]), [1, 2]);
  assert.deepEqual(maxHourly([3], null), [3]);
});

test('pulseira: dias recebem passos (o maior) e FC mín./máx.; dia sem origem é criado', () => {
  const s: BandSeries = {
    hr: [{ t: at('2026-12-13', 8), bpm: 55 }, { t: at('2026-12-13', 12), bpm: 120 }, { t: at('2026-12-12', 9), bpm: 70 }],
    steps: [{ t: at('2026-12-13', 8), steps: 4000 }, { t: at('2026-12-12', 8), steps: 3000 }],
  };
  const out = withBandDays([{ date: '2026-12-13', steps: 5000, avgHr: 72, minHr: 60, maxHr: 110 }], s);
  const d13 = out.find((d) => d.date === '2026-12-13')!, d12 = out.find((d) => d.date === '2026-12-12')!;
  assert.equal(d13.steps, 5000);
  assert.equal(d13.avgHr, 72);
  assert.equal(d13.minHr, 55);
  assert.equal(d13.maxHr, 120);
  assert.equal(d12.steps, 3000);
  assert.equal(d12.avgHr, 70);
  assert.deepEqual(out.map((d) => d.date), ['2026-12-12', '2026-12-13']);
});

test('pulseira: hoje junta a FC (5 em 5 min) e os passos por hora; sem dado da pulseira fica igual', () => {
  const today = { date: '2026-12-13', hr: [{ t: at('2026-12-13', 7), bpm: 65 }], stepsByHour: new Array(24).fill(0) };
  today.stepsByHour[8] = 500;
  const s: BandSeries = { hr: [{ t: at('2026-12-13', 9), bpm: 90 }], steps: [{ t: at('2026-12-13', 8), steps: 300 }, { t: at('2026-12-13', 10), steps: 200 }] };
  const out = withBandToday(today, s, '2026-12-13')!;
  assert.deepEqual(out.hr.map((p) => p.bpm), [65, 90]);
  assert.equal(out.stepsByHour[8], 500);
  assert.equal(out.stepsByHour[10], 200);
  assert.equal(withBandToday(today, { hr: [], steps: [] }, '2026-12-13'), today);
  // sem dados da origem hoje: a pulseira sozinha monta o dia
  assert.equal(withBandToday(null, s, '2026-12-13')!.stepsByHour[10], 200);
});

test('pulseira: FC repetida no mesmo instante fica a da origem', () => {
  assert.deepEqual(mergeHr([{ t: 1, bpm: 60 }], [{ t: 1, bpm: 99 }, { t: 2, bpm: 70 }]), [{ t: 1, bpm: 60 }, { t: 2, bpm: 70 }]);
});

test('pulseira: leitura do aparelho vira pontos (passos na hora local, FC em ms)', () => {
  const s = toBandSeries(
    [{ date: '2026-12-13', steps: 120, distanceM: 80, intervals: [{ date: '2026-12-13', slot: 32, startMinute: 480, steps: 120, distanceM: 80 }] }],
    [{ time: 1_800_000_000, bpm: 70 }],
  );
  assert.deepEqual(s.steps, [{ t: at('2026-12-13', 8), steps: 120 }]);
  assert.deepEqual(s.hr, [{ t: 1_800_000_000_000, bpm: 70 }]);
});

test('histórico de FC: com o início do dia pedido, a posição 0 vale 00:00 desse dia', () => {
  const frames = [
    { kind: 'meta' as const, totalPackets: 2, intervalMin: 5 },
    { kind: 'start' as const, timestamp: 999_999, values: [60, 61, 0, 0, 0, 0, 0, 0, 0] },
  ];
  assert.deepEqual(buildHeartSamples(frames, 1000).map((x) => x.time), [1000, 1300]);
  assert.deepEqual(buildHeartSamples(frames).map((x) => x.time), [999_999, 1_000_299]);
});
