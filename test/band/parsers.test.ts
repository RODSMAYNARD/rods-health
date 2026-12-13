import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHeartSamples, isPlausibleBloodPressure, parseBattery, parseBloodPressure, parseHeartHistory, parseHeartRealtime, parseSteps, summarizeSteps,
  type HeartHistoryFrame, type StepsFrame,
} from '../../src/band/device/qc/parsers';
import { fromHex } from '../../src/band/device/qc/protocol';
import { fixtureFrames } from './helpers';

const op = (f: Uint8Array) => f[0];

test('bateria: resposta `03 44` = 68%', () => {
  const b = parseBattery(fromHex('03440000000000000000000000000047'));
  assert.equal(b.level, 68);
  assert.equal(b.chargingExperimental, false);
  assert.throws(() => parseBattery(fromHex('04000000000000000000000000000004')));
});

test('passos: um quadro do log', () => {
  const p = parseSteps(fromHex('43261203040110ae0b580038000000dc'));
  assert.deepEqual(p, {
    kind: 'interval', date: '2026-12-03', slot: 4, startMinute: 60, packet: 1, totalPackets: 16,
    caloriesRawExperimental: 0x0bae, steps: 88, distanceM: 56,
  });
  assert.deepEqual(parseSteps(fromHex('43f01000000000000000000000000043')), { kind: 'header', totalPackets: 16 });
});

test('passos: dia 03/12 do log tem 16 pacotes e soma 4.132 passos / 2.848 m', () => {
  const frames: StepsFrame[] = fixtureFrames().filter((f) => op(f) === 0x43).map(parseSteps);
  const days = summarizeSteps(frames);
  const d3 = days.find((d) => d.date === '2026-12-03')!;
  assert.equal(d3.intervals.length, 16);
  assert.equal(d3.steps, 4132);
  assert.equal(d3.distanceM, 2848);
  // 04/12 é parcial e cresce a cada sincronização; o último valor visto no log é 3.019 passos
  assert.equal(days.find((d) => d.date === '2026-12-04')!.steps, 3019);
  // o log traz 8 dias seguidos (27/11 a 04/12)
  assert.equal(days.length, 8);
});

test('FC em tempo real: 75 bpm no log; zeros enquanto mede', () => {
  assert.deepEqual(parseHeartRealtime(fromHex('6901004b0000140300000000000000cc')), { type: 1, error: 0, bpm: 75 });
  assert.equal(parseHeartRealtime(fromHex('6901000000000000000000000000006a')).bpm, 0);
  const all = fixtureFrames().filter((f) => op(f) === 0x69).map(parseHeartRealtime);
  assert.ok(all.length > 20);
  const bpms = all.map((x) => x.bpm).filter((v) => v > 0);
  assert.ok(bpms.length > 0 && bpms.every((v) => v >= 40 && v <= 200), String(bpms));
  assert.ok(all.every((x) => x.error === 0));
});

test('histórico de FC: o dia do log tem amostras plausíveis a cada 5 min', () => {
  const frames: HeartHistoryFrame[] = [];
  const raw = fixtureFrames().filter((f) => op(f) === 0x15);
  // primeira resposta completa: do pacote 0 até 23
  let i = raw.findIndex((f) => f[1] === 0);
  for (; i < raw.length; i++) {
    frames.push(parseHeartHistory(raw[i]));
    if (raw[i][1] === 23) break;
  }
  assert.deepEqual(frames[0], { kind: 'meta', totalPackets: 24, intervalMin: 5 });
  assert.equal(frames[1].kind, 'start');
  const samples = buildHeartSamples(frames);
  assert.ok(samples.length > 100);
  assert.ok(samples.every((s) => s.bpm >= 30 && s.bpm <= 220));
  for (let k = 1; k < samples.length; k++) assert.equal((samples[k].time - samples[0].time) % 300, 0);
  assert.equal(samples[0].bpm, 0x6a); // primeiro valor do pacote 9 (slot 100)
});

test('histórico de FC: sintético (pacote 1 com timestamp + 9 valores)', () => {
  const frames: HeartHistoryFrame[] = [
    { kind: 'meta', totalPackets: 3, intervalMin: 5 },
    { kind: 'start', timestamp: 1000, values: [60, 0, 0, 0, 0, 0, 0, 0, 61] },
    { kind: 'data', packet: 2, values: [70, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 71] },
  ];
  assert.deepEqual(buildHeartSamples(frames), [
    { time: 1000, bpm: 60 }, { time: 1000 + 8 * 300, bpm: 61 }, { time: 1000 + 9 * 300, bpm: 70 }, { time: 1000 + 21 * 300, bpm: 71 },
  ]);
});

test('pressão arterial: quadros reais do log (108/68 e 109/74 no app de referência)', () => {
  assert.deepEqual(parseBloodPressure(fromHex('6905004b6c4417030000000000000083')), { error: 0, heartRate: 75, systolic: 108, diastolic: 68 });
  assert.deepEqual(parseBloodPressure(fromHex('6905004a6d4a1f030000000000000091')), { error: 0, heartRate: 74, systolic: 109, diastolic: 74 });
  const medindo = parseBloodPressure(fromHex('6905000000000000000000000000006e'));
  assert.equal(medindo.systolic, 0);
  assert.equal(medindo.diastolic, 0);
  assert.throws(() => parseBloodPressure(fromHex('6901000000000000000000000000006a')), /pressão/);
});

test('pressão arterial: só aceita valores plausíveis', () => {
  assert.equal(isPlausibleBloodPressure(108, 68), true);
  assert.equal(isPlausibleBloodPressure(0, 0), false);
  assert.equal(isPlausibleBloodPressure(68, 108), false, 'sistólica menor que a diastólica');
  assert.equal(isPlausibleBloodPressure(300, 90), false);
});
