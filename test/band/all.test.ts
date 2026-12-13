import test from 'node:test';
import assert from 'node:assert/strict';
import { isEmptyReadings, measureAll } from '../../src/band/device/all';

const fake = (o: { bp?: any; spo2?: number | null; hr?: number | null; noSpo2?: boolean }) => {
  const calls: string[] = [];
  const d: any = {
    measureBloodPressure: async () => { calls.push('bp'); return o.bp ?? null; },
    measureHeartRate: async () => { calls.push('hr'); return o.hr ?? null; },
  };
  if (!o.noSpo2) d.measureSpo2 = async () => { calls.push('spo2'); return o.spo2 ?? null; };
  return { d, calls };
};

test('Medir tudo: pressão primeiro (traz a FC), depois oxigenação, sem medir a FC de novo', async () => {
  const { d, calls } = fake({ bp: { systolic: 129, diastolic: 77, heartRate: 88 }, spo2: 99 });
  assert.deepEqual(await measureAll(d), { heartRate: 88, spo2: 99, bloodPressure: { systolic: 129, diastolic: 77, heartRate: 88 } });
  assert.deepEqual(calls, ['bp', 'spo2']);
});

test('Medir tudo: pressão sem FC mede a FC no fim; oxigenação que falha fica null', async () => {
  const { d, calls } = fake({ bp: { systolic: 120, diastolic: 80, heartRate: null }, spo2: null, hr: 70 });
  const r = await measureAll(d);
  assert.equal(r.heartRate, 70); assert.equal(r.spo2, null);
  assert.deepEqual(calls, ['bp', 'spo2', 'hr']);
});

test('Medir tudo: pulseira sem oxigenação e nada medido = vazio (a tela mostra o erro)', async () => {
  const { d } = fake({ noSpo2: true });
  const r = await measureAll(d);
  assert.ok(isEmptyReadings(r));
});
