import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trainAdvice, trainingLoad } from '../src/core/load';

const DAY = 86400000, now = Date.UTC(2026, 11, 9, 12);
const s = (daysAgo: number, sets: number) => ({ at: now - daysAgo * DAY, title: 't', sets });

test('carga: base sem histórico suficiente', () => {
  assert.equal(trainingLoad([s(1, 20), s(10, 20)], now).state, 'base');
});
test('carga: proporção da semana vs média das 4 anteriores', () => {
  const ss = [s(1, 30), s(3, 30), s(8, 20), s(15, 20), s(22, 20), s(29, 20)];
  const l = trainingLoad(ss, now);
  assert.equal(l.acute, 60); assert.equal(l.chronic, 20); assert.equal(l.ratio, 3); assert.equal(l.state, 'high');
  assert.equal(trainingLoad([s(1, 20), s(8, 20), s(15, 20), s(22, 20), s(29, 20)], now).state, 'ok');
  assert.equal(trainingLoad([s(1, 5), s(8, 20), s(15, 20), s(22, 20), s(29, 20)], now).state, 'low');
});
test('decisão do dia: carga alta ou prontidão baixa = leve', () => {
  assert.equal(trainAdvice(90, 'high'), 'easy');
  assert.equal(trainAdvice(40, 'ok'), 'easy');
  assert.equal(trainAdvice(80, 'ok'), 'push');
  assert.equal(trainAdvice(60, 'low'), 'normal');
});
