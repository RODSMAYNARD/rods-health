import test from 'node:test';
import assert from 'node:assert/strict';
import { BandError, QcBandDriver, normalizeAddress, type BleCharacteristicLike, type BleDeviceLike, type BleManagerLike } from '../../src/band/device/qc/driver';
import { buildFrame, fromBase64, fromHex, toBase64, toHex, QC_NOTIFY_UUID, QC_SERVICE_UUID, QC_WRITE_UUID } from '../../src/band/device/qc/protocol';
import { fixtureFrames } from './helpers';

/** Pulseira falsa: responde aos comandos com quadros reais do log. */
class FakeBand implements BleDeviceLike {
  id = 'FAKE-ID'; name: string | null = 'H59_9302'; rssi = -60;
  written: string[] = [];
  notify: ((e: null, c: BleCharacteristicLike) => void) | null = null;
  disc: (() => void) | null = null;
  monitored: string[] = [];
  responder: (hex: string) => string[] = () => [];
  async discoverAllServicesAndCharacteristics() { return this; }
  async writeCharacteristicWithoutResponseForService(service: string, ch: string, b64: string) {
    assert.equal(service, QC_SERVICE_UUID); assert.equal(ch, QC_WRITE_UUID);
    const hex = toHex(fromBase64(b64));
    this.written.push(hex);
    setTimeout(() => this.responder(hex).forEach((r) => this.emit(r)), 1);
  }
  emit(hex: string) { this.notify?.(null, { value: toBase64(fromHex(hex)) }); }
  monitorCharacteristicForService(_s: string, ch: string, l: (e: null, c: BleCharacteristicLike) => void) {
    this.monitored.push(ch);
    if (ch === QC_NOTIFY_UUID) this.notify = l;
    return { remove: () => { if (ch === QC_NOTIFY_UUID) this.notify = null; } };
  }
  onDisconnected(l: () => void) { this.disc = l; return { remove: () => { this.disc = null; } }; }
  async cancelConnection() { return this; }
}

const fixtureHex = () => fixtureFrames().map((f) => toHex(f));
const reply = (opcodeHex: string, band: FakeBand) => (hex: string): string[] => {
  if (hex.startsWith('01')) return [fixtureHex().find((h) => h.startsWith('01'))!];
  if (hex.startsWith('03')) return ['03440000000000000000000000000047'];
  return band.responder(hex);
};

function setup(commandTimeoutMs = 200) {
  const band = new FakeBand();
  let scanListener: ((e: null, d: BleDeviceLike | null) => void) | null = null;
  const ble: BleManagerLike = {
    startDeviceScan: (_u, _o, l) => { scanListener = l as typeof scanListener; },
    stopDeviceScan: () => {},
    connectToDevice: async () => band,
  };
  const driver = new QcBandDriver(ble, { commandTimeoutMs, now: () => new Date(2026, 11, 4, 17, 54, 23) });
  return { band, driver, scan: () => scanListener! };
}

test('conectar: liga notificações, envia a hora e fica conectado', async () => {
  const { band, driver } = setup();
  band.responder = reply('', band);
  await driver.connect('FAKE-ID');
  assert.equal(driver.connected, true);
  assert.ok(band.monitored.includes(QC_NOTIFY_UUID));
  assert.equal(band.written[0], '012612041754230000000000000000cb');
});

test('bateria: 68%', async () => {
  const { band, driver } = setup();
  band.responder = reply('', band);
  await driver.connect('FAKE-ID');
  const b = await driver.battery();
  assert.equal(b.level, 68);
});

test('passos: sincroniza o dia 03/12 inteiro com a resposta real', async () => {
  const { band, driver } = setup();
  const steps = fixtureHex().filter((h) => h.startsWith('43'));
  const day3 = steps.slice(0, 17); // cabeçalho + 16 pacotes
  band.responder = (hex) => {
    if (hex.startsWith('43')) return hex[3] === '0' && hex.slice(2, 4) === '00' ? day3 : ['43ff0000000000000000000000000042'];
    return reply('', band)(hex);
  };
  await driver.connect('FAKE-ID');
  const days = await driver.syncSteps(2);
  assert.equal(days.length, 1);
  assert.equal(days[0].date, '2026-12-03');
  assert.equal(days[0].steps, 4132);
  assert.deepEqual(band.written.filter((w) => w.startsWith('43')), ['43000f005f01000000000000000000b2', '43010f005f01000000000000000000b3']);
});

test('FC em tempo real: ignora zeros e devolve 75 bpm', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('69')
    ? ['6901000000000000000000000000006a', '69010000000005030000000000000072', '6901004b0000140300000000000000cc']
    : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureHeartRate({ timeoutMs: 500 }), 75);
});

test('FC em tempo real: ignora a medição de pressão pedida por outro app', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('69')
    ? ['6905004b6c4417030000000000000083', '6901004b0000140300000000000000cc']
    : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureHeartRate({ timeoutMs: 500 }), 75);
});

test('FC em tempo real: sem resposta devolve null (timeout)', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('69') ? [] : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureHeartRate({ timeoutMs: 50 }), null);
});

test('pressão arterial: ignora zeros, devolve 108/68 e encerra a medição com 6a 05', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('6a') ? [] : hex.startsWith('69')
    ? ['6905000000000000000000000000006e', '6905004b6c4417030000000000000083']
    : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.deepEqual(await driver.measureBloodPressure({ timeoutMs: 500 }), { systolic: 108, diastolic: 68, heartRate: 75 });
  assert.ok(band.written.includes('69052500000000000000000000000093'), 'enviou o início igual ao log');
  assert.ok(band.written.includes('6a05000000000000000000000000006f'), 'enviou o encerramento');
});

test('pressão arterial: sem resposta devolve null e ainda encerra a medição', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('6a') ? [] : hex.startsWith('69') ? [] : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureBloodPressure({ timeoutMs: 50 }), null);
  assert.ok(band.written.includes('6a05000000000000000000000000006f'));
});

test('pressão arterial: ignora quadro de FC (tipo 01) e valor implausível vira null', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('6a') ? [] : hex.startsWith('69')
    ? ['6901004b0000140300000000000000cc', '6905004a2d4a1f030000000000000051']
    : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureBloodPressure({ timeoutMs: 500 }), null);
});

test('timeout de comando vira BandError e a fila segue funcionando', async () => {
  const { band, driver } = setup(40);
  band.responder = (hex) => (hex.startsWith('03') ? [] : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  await assert.rejects(driver.battery(), (e: unknown) => e instanceof BandError && e.code === 'timeout');
  band.responder = reply('', band);
  assert.equal((await driver.battery()).level, 68);
});

test('fila: comandos simultâneos são enviados um por vez, na ordem', async () => {
  const { band, driver } = setup();
  const order: string[] = [];
  band.responder = reply('', band);
  await driver.connect('FAKE-ID');
  band.written.length = 0;
  const a = driver.battery().then(() => order.push('a'));
  const b = driver.battery().then(() => order.push('b'));
  await Promise.resolve();
  assert.equal(band.written.length, 1, 'só um comando em voo');
  await Promise.all([a, b]);
  assert.deepEqual(order, ['a', 'b']);
  assert.equal(band.written.length, 2);
});

test('quadros com checksum errado e de outro opcode são ignorados', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('03') ? ['03440000000000000000000000000099', '6901000000000000000000000000006a', '03440000000000000000000000000047'] : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal((await driver.battery()).level, 68);
  assert.equal(driver.droppedFrames, 1);
});

test('desconexão: falha o comando pendente, avisa e bloqueia novos', async () => {
  const { band, driver } = setup(500);
  band.responder = (hex) => (hex.startsWith('03') ? [] : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  let told = 0;
  driver.onDisconnected(() => told++);
  const p = driver.battery();
  setTimeout(() => band.disc?.(), 5);
  await assert.rejects(p, (e: unknown) => e instanceof BandError && e.code === 'not-connected');
  assert.equal(told, 1);
  assert.equal(driver.connected, false);
  await assert.rejects(driver.battery(), (e: unknown) => e instanceof BandError && e.code === 'not-connected');
});

test('busca: só lista H59_, sem repetir', async () => {
  const { driver, scan } = setup();
  const found: string[] = [];
  const done = driver.scan((d) => found.push(d.name), { timeoutMs: 50 });
  const mk = (id: string, name: string | null) => ({ id, name, rssi: -50 } as BleDeviceLike);
  scan()(null, mk('1', 'H59_9302'));
  scan()(null, mk('1', 'H59_9302'));
  scan()(null, mk('2', 'Mi Band'));
  scan()(null, mk('3', null));
  await done;
  assert.deepEqual(found, ['H59_9302']);
});

test('endereço digitado: aceita com ou sem separadores e recusa o resto', () => {
  assert.equal(normalizeAddress(' aa:bb:cc:dd:ee:ff '), 'AA:BB:CC:DD:EE:FF');
  assert.equal(normalizeAddress('AABBCCDDEEFF'), 'AA:BB:CC:DD:EE:FF');
  assert.equal(normalizeAddress('aa-bb-cc-dd-ee-ff'), 'AA:BB:CC:DD:EE:FF');
  assert.equal(normalizeAddress('AA:BB:CC:DD:EE'), null);
  assert.equal(normalizeAddress('GG:BB:CC:DD:EE:FF'), null);
});

test('oxigenação: pede 69 03, ignora FC e pressão de outro app, devolve 98 e encerra com 6a 03', async () => {
  const { band, driver } = setup();
  const spo2 = (v: number) => toHex(buildFrame(0x69, [0x03, 0x00, v]));
  band.responder = (hex) => (hex.startsWith('6a') ? [] : hex.startsWith('69')
    ? [spo2(0), '6901004b0000140300000000000000cc', '6905004b6c4417030000000000000083', spo2(98)]
    : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureSpo2({ timeoutMs: 500 }), 98);
  assert.ok(band.written.includes(toHex(buildFrame(0x69, [0x03]))), 'enviou o início');
  assert.ok(band.written.includes(toHex(buildFrame(0x6a, [0x03]))), 'enviou o encerramento');
});

test('oxigenação: pulseira que não responde ou valor implausível vira null', async () => {
  const { band, driver } = setup();
  band.responder = (hex) => (hex.startsWith('69') || hex.startsWith('6a') ? [] : reply('', band)(hex));
  await driver.connect('FAKE-ID');
  assert.equal(await driver.measureSpo2({ timeoutMs: 50 }), null);
  band.responder = (hex) => (hex.startsWith('6a') ? [] : hex.startsWith('69') ? [toHex(buildFrame(0x69, [0x03, 0x00, 40]))] : reply('', band)(hex));
  assert.equal(await driver.measureSpo2({ timeoutMs: 500 }), null);
});
