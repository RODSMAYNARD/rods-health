import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downsample, eachHcHrSample, eachPoint, summarizeWorkoutHr } from '../src/core/hr';
import type { HrPoint } from '../src/core/types';
import { iso, local } from './helpers';

const T0 = local(2026, 12, 7);
/** Um batimento por segundo, alternando 60/80. */
const perSecond = (n: number): HrPoint[] => Array.from({ length: n }, (_, i) => ({ t: T0 + i * 1000, bpm: i % 2 ? 80 : 60 }));

test('86.400 batimentos: resume o dia em 288 pontos sem travar', () => {
  const records = [{ samples: perSecond(86400).map((p) => ({ time: iso(p.t), beatsPerMinute: p.bpm })) }];
  const t = performance.now();
  const out = downsample(eachHcHrSample(records));
  assert.ok(performance.now() - t < 1500, `demorou ${Math.round(performance.now() - t)} ms`);
  assert.equal(out.length, 288);
  assert.deepEqual(out[0], { t: T0, bpm: 70 });
});

test('500 mil batimentos num treino: não estoura a pilha e os pontos ficam limitados', () => {
  const pts = perSecond(500_000);
  const r = summarizeWorkoutHr(pts, T0, T0 + 500_000_000)!;
  assert.equal(r.min, 60);
  assert.equal(r.max, 80);
  assert.equal(r.avg, 70);
  assert.ok(r.points.length <= 1000, String(r.points.length));
});

test('valores impossíveis do sensor (0, 255) ficam de fora', () => {
  const r = summarizeWorkoutHr([{ t: T0, bpm: 0 }, { t: T0 + 1, bpm: 100 }, { t: T0 + 2, bpm: 255 }], T0, T0 + 10)!;
  assert.deepEqual([r.min, r.max, r.avg], [100, 100, 100]);
  assert.deepEqual(downsample(eachPoint([{ t: T0, bpm: 255 }])), []);
});

test('sem batimentos no intervalo = null', () => {
  assert.equal(summarizeWorkoutHr([{ t: T0, bpm: 90 }], T0 + 10, T0 + 20), null);
});

test('downsample só considera a partir de `fromMs`', () => {
  assert.deepEqual(downsample(eachPoint([{ t: T0 - 1000, bpm: 50 }, { t: T0, bpm: 90 }]), 5, T0), [{ t: T0, bpm: 90 }]);
});
