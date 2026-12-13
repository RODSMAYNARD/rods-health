import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertFrame, buildFrame, checksum, cmdBattery, cmdBloodPressureStart, cmdHeartHistory, cmdHeartRealtimeStart, cmdRealtimeStop, cmdSetTime, cmdSteps,
  fromBase64, fromHex, isValidFrame, toBase64, toHex, QC_NOTIFY_UUID, QC_SERVICE_UUID, QC_WRITE_UUID,
} from '../../src/band/device/qc/protocol';
import { fixtureFrames } from './helpers';

test('UUIDs do serviço de comandos', () => {
  assert.equal(QC_SERVICE_UUID, '6e40fff0-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(QC_WRITE_UUID, '6e400002-b5a3-f393-e0a9-e50e24dcca9e');
  assert.equal(QC_NOTIFY_UUID, '6e400003-b5a3-f393-e0a9-e50e24dcca9e');
});

test('comandos batem byte a byte com o log real', () => {
  assert.equal(toHex(cmdBattery()), '03000000000000000000000000000003');
  assert.equal(toHex(cmdSteps(0)), '43000f005f01000000000000000000b2');
  assert.equal(toHex(cmdSteps(1)), '43010f005f01000000000000000000b3');
  assert.equal(toHex(cmdHeartRealtimeStart()), '6901000000000000000000000000006a');
  assert.equal(toHex(cmdHeartHistory(0x6b12fe52)), '1552fe126b00000000000000000000e2');
  // 26/12/04 17:54:23 (hora local do Date)
  assert.equal(toHex(cmdSetTime(new Date(2026, 11, 4, 17, 54, 23))), '012612041754230000000000000000cb');
});

test('todos os quadros RX do log fecham o checksum', () => {
  const frames = fixtureFrames();
  assert.ok(frames.length > 500);
  for (const f of frames) assert.ok(isValidFrame(f), toHex(f));
});

test('validação rejeita tamanho e checksum errados', () => {
  const f = buildFrame(0x03);
  assert.doesNotThrow(() => assertFrame(f));
  const bad = Uint8Array.from(f); bad[15] ^= 1;
  assert.throws(() => assertFrame(bad), /checksum/);
  assert.throws(() => assertFrame(f.slice(0, 15)), /15 bytes/);
  assert.equal(checksum(Uint8Array.from([0xff, 0x02]), 2), 0x01, 'checksum respeita mod 256 (2 bytes)');
  assert.throws(() => buildFrame(0x01, new Array(15).fill(0)));
});

test('hex e base64 ida e volta', () => {
  const f = cmdSetTime(new Date(2026, 11, 4, 1, 2, 3));
  assert.deepEqual(fromHex(toHex(f)), f);
  assert.deepEqual(fromBase64(toBase64(f)), f);
  assert.equal(toBase64(Uint8Array.from([1, 2, 3, 4])), 'AQIDBA==');
  assert.equal(toBase64(new TextEncoder().encode('Man')), 'TWFu');
});

test('comandos de pressão arterial iguais ao log do app de referência', () => {
  assert.equal(toHex(cmdBloodPressureStart()), '69052500000000000000000000000093');
  assert.equal(toHex(cmdRealtimeStop(0x05)), '6a05000000000000000000000000006f');
});
