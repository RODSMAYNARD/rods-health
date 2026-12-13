import test from 'node:test';
import assert from 'node:assert/strict';
import { addReading, shouldAutoMeasure, AUTO_MEASURE_AFTER_MS, type BloodPressureReading } from '../../src/band/device/history';

const r = (at: number): BloodPressureReading => ({ at, systolic: 124, diastolic: 80, heartRate: 69 });

test('histórico: mais nova primeiro, sem repetir o mesmo instante e com limite', () => {
  assert.deepEqual(addReading([r(10)], r(20)).map((x) => x.at), [20, 10]);
  assert.deepEqual(addReading([r(20), r(10)], r(15)).map((x) => x.at), [20, 15, 10]);
  assert.deepEqual(addReading([r(20), r(10)], r(20)).map((x) => x.at), [20, 10]);
  assert.deepEqual(addReading([r(30), r(20), r(10)], r(40), 3).map((x) => x.at), [40, 30, 20]);
});

test('medir sozinho: só se não há medição recente', () => {
  const now = 1_000_000_000;
  assert.equal(shouldAutoMeasure([], now), true);
  assert.equal(shouldAutoMeasure([r(now - AUTO_MEASURE_AFTER_MS + 1)], now), false);
  assert.equal(shouldAutoMeasure([r(now - AUTO_MEASURE_AFTER_MS)], now), true);
  // relógio do aparelho voltou: não trava a medição para sempre
  assert.equal(shouldAutoMeasure([r(now + 24 * 3600 * 1000)], now), true);
});
