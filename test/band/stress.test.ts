import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStressSlots, parseStressHistory } from '../../src/band/device/qc/parsers';
import { QcBandDriver, type BleDeviceLike } from '../../src/band/device/qc/driver';
import { buildFrame, cmdStressHistory, fromBase64, fromHex, toBase64, toHex, QC_NOTIFY_UUID } from '../../src/band/device/qc/protocol';
import { mergeStressDay } from '../../src/band/device/history';
import { fixtureFrames } from './helpers';

/** A primeira resposta real ao `37` na captura da H59 (5 quadros). */
const real = () => fixtureFrames().filter((f) => f[0] === 0x37).slice(0, 5);

test('pedido de estresse: comando 37 sem dados', () => {
  assert.equal(toHex(cmdStressHistory()), '37000000000000000000000000000037');
});

test('estresse: 48 leituras de 30 em 30 min; a captura vai das 09:00 às 17:30', () => {
  const v = buildStressSlots(real().map(parseStressHistory));
  assert.equal(v.length, 48);
  assert.deepEqual(v.slice(18, 36), [48, 42, 60, 43, 30, 45, 45, 34, 25, 60, 51, 60, 42, 29, 33, 30, 33, 30]);
  assert.equal(v.slice(0, 18).some((x) => x > 0), false);
  assert.equal(v.slice(36).some((x) => x > 0), false);
});

test('estresse: pulseira sem dados responde 37 ff e o dia fica vazio', () => {
  assert.deepEqual(buildStressSlots([parseStressHistory(fromHex('37ff0000000000000000000000000036'))]), []);
});

test('estresse: intervalo diferente de 30 min não é lido (os horários sairiam errados)', () => {
  const meta = buildFrame(0x37, [0, 5, 60]);
  assert.deepEqual(buildStressSlots([meta, ...real().slice(1)].map(parseStressHistory)), []);
});

test('estresse: horário que ainda não chegou não é de hoje', () => {
  const full = new Array(48).fill(40);
  const [day] = mergeStressDay([], new Date(2026, 11, 8, 1, 14).getTime(), full);
  assert.equal(day.date, '2026-12-08');
  assert.deepEqual(day.values.slice(0, 4), [40, 40, 40, 0]);
});

test('estresse: nova leitura do mesmo dia completa a anterior sem apagar; dia vazio não entra', () => {
  const at = new Date(2026, 11, 8, 23, 59).getTime();
  const a = new Array(48).fill(0); a[2] = 33;
  const b = new Array(48).fill(0); b[3] = 61;
  const one = mergeStressDay([], at, a);
  const two = mergeStressDay(one, at, b);
  assert.equal(two.length, 1);
  assert.deepEqual([two[0].values[2], two[0].values[3]], [33, 61]);
  assert.deepEqual(mergeStressDay([], at, new Array(48).fill(0)), []);
  const next = mergeStressDay(two, new Date(2026, 11, 9, 12, 0).getTime(), a);
  assert.deepEqual(next.map((d) => d.date), ['2026-12-09', '2026-12-08']);
});

/** Pulseira falsa que responde ao `37` com a resposta real; devolve o driver e o que foi escrito. */
async function connected(opts: { stressConfirmed?: boolean }) {
  const replies = real().map((f) => toHex(f));
  const written: string[] = [];
  let notify: ((e: null, c: { value: string }) => void) | null = null;
  const emit = (hex: string) => notify?.(null, { value: toBase64(fromHex(hex)) });
  const band: BleDeviceLike = {
    id: 'X', name: 'H59_9302',
    discoverAllServicesAndCharacteristics: async () => band,
    writeCharacteristicWithoutResponseForService: async (_s, _c, b64) => {
      const hex = toHex(fromBase64(b64));
      written.push(hex);
      setTimeout(() => (hex.startsWith('37') ? replies : [hex]).forEach(emit), 1);
    },
    monitorCharacteristicForService: (_s, ch, l) => { if (ch === QC_NOTIFY_UUID) notify = l as typeof notify; return { remove: () => {} }; },
    onDisconnected: () => ({ remove: () => {} }),
    cancelConnection: async () => {},
  };
  const driver = new QcBandDriver({ startDeviceScan: () => {}, stopDeviceScan: () => {}, connectToDevice: async () => band }, { commandTimeoutMs: 200, ...opts });
  await driver.connect('X');
  return { driver, written };
}

test('driver: sem escolha do app, o estresse é pedido à pulseira', async () => {
  const { driver, written } = await connected({});
  await driver.stressToday();
  assert.equal(written.at(-1), '37000000000000000000000000000037');
});

test('driver: com o pedido desligado, nada é enviado', async () => {
  const { driver, written } = await connected({ stressConfirmed: false });
  assert.deepEqual(await driver.stressToday(), []);
  assert.equal(written.some((h) => h.startsWith('37')), false);
});

test('driver: confirmado, pede o estresse e junta a resposta real da pulseira', async () => {
  const { driver, written } = await connected({ stressConfirmed: true });
  const v = await driver.stressToday();
  assert.equal(written.at(-1), '37000000000000000000000000000037');
  assert.deepEqual([v[18], v[35], v.length], [48, 30, 48]);
});
