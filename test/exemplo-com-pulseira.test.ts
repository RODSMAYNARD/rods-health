import test from 'node:test';
import assert from 'node:assert/strict';
import { hasDevice, sampleOffByBand, sampleShown } from '../src/core/band';

// Rod (14/12): o cliente final nunca vê dado de exemplo; a pulseira pareada conta como dispositivo.
const off = { paired: false, hasData: false };
const asked = { sample: true, connected: false };

test('app do cliente (exemplo não liberado): um sample:true já salvo é ignorado', () => {
  assert.equal(sampleShown(asked, off, false), false);
});

test('app de teste (exemplo liberado): mostra o exemplo pedido, sem nenhum dispositivo', () => {
  assert.equal(sampleShown(asked, off, true), true);
  assert.equal(sampleShown({ sample: false, connected: false }, off, true), false);
});

test('pulseira pareada ou com dados: o exemplo nunca esconde o dado real, nem no app de teste', () => {
  assert.equal(sampleShown(asked, { paired: true, hasData: false }, true), false);
  assert.equal(sampleShown(asked, { paired: false, hasData: true }, true), false);
  assert.equal(sampleShown({ sample: true, connected: true }, off, true), false);
});

test('parear a pulseira desliga o exemplo guardado; sem pulseira fica como estava', () => {
  assert.equal(sampleOffByBand(true, { paired: true, hasData: false }), true);
  assert.equal(sampleOffByBand(true, { paired: false, hasData: true }), true);
  assert.equal(sampleOffByBand(true, off), false);
  assert.equal(sampleOffByBand(false, { paired: true, hasData: true }), false);
});

test('pulseira pareada conta como dispositivo: sem a tela de conectar por cima', () => {
  assert.equal(hasDevice(false, 0, { paired: true, hasData: false }), true);
  assert.equal(hasDevice(false, 0, { paired: false, hasData: true }), true);
  assert.equal(hasDevice(true, 3, off), true);
  assert.equal(hasDevice(true, 0, off), false);
  assert.equal(hasDevice(false, 0, off), false);
});
