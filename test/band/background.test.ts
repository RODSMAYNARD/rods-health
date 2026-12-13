import test from 'node:test';
import assert from 'node:assert/strict';
import { measureInBackground, BACKGROUND_MEASURE_AFTER_MS } from '../../src/band/device/background';
import type { HealthBandDriver } from '../../src/band/device/qc/driver';
import type { BloodPressure } from '../../src/band/device/types';

const NOW = 1_000_000_000;
const bp: BloodPressure = { systolic: 122, diastolic: 77, heartRate: 67 };

function fake(opts: { connected?: boolean; result?: BloodPressure | null; failConnect?: boolean } = {}) {
  const calls: string[] = [];
  const driver = {
    connected: opts.connected ?? false,
    async connect() { calls.push('connect'); if (opts.failConnect) throw new Error('longe'); },
    async measureBloodPressure() { calls.push('measure'); return opts.result === undefined ? bp : opts.result; },
    async disconnect() { calls.push('disconnect'); },
  } as unknown as HealthBandDriver;
  return { driver, calls };
}

test('segundo plano: conecta, mede, guarda a hora e desconecta', async () => {
  const { driver, calls } = fake();
  assert.deepEqual(await measureInBackground(driver, 'ID', [], () => NOW), { outcome: 'measured', reading: { ...bp, at: NOW } });
  assert.deepEqual(calls, ['connect', 'measure', 'disconnect']);
});

test('segundo plano: conexão já aberta pela tela não é refeita nem derrubada', async () => {
  const { driver, calls } = fake({ connected: true });
  await measureInBackground(driver, 'ID', [], () => NOW);
  assert.deepEqual(calls, ['measure']);
});

test('segundo plano: medição recente não toca na pulseira', async () => {
  const { driver, calls } = fake();
  const history = [{ ...bp, at: NOW - BACKGROUND_MEASURE_AFTER_MS + 1 }];
  assert.deepEqual(await measureInBackground(driver, 'ID', history, () => NOW), { outcome: 'recent' });
  assert.deepEqual(calls, []);
});

test('segundo plano: sem leitura e pulseira fora de alcance', async () => {
  assert.deepEqual(await measureInBackground(fake({ result: null }).driver, 'ID', [], () => NOW), { outcome: 'no-reading' });
  const far = fake({ failConnect: true });
  assert.deepEqual(await measureInBackground(far.driver, 'ID', [], () => NOW), { outcome: 'failed' });
  assert.deepEqual(far.calls, ['connect', 'disconnect']);
});
