import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bpByDay } from '../src/core/metrics';
import { local } from './helpers';

test('pressão por dia: média das medições do dia; dia sem medição fica vazio', () => {
  const r = bpByDay([
    { at: local(2026, 12, 6, 8, 0), systolic: 120, diastolic: 80 },
    { at: local(2026, 12, 6, 22, 0), systolic: 131, diastolic: 85 },
    { at: local(2026, 12, 1, 9, 0), systolic: 150, diastolic: 95 }, // fora do período
  ], ['2026-12-06', '2026-12-07']);
  assert.deepEqual(r, [{ date: '2026-12-06', systolic: 126, diastolic: 83 }, { date: '2026-12-07' }]);
});
