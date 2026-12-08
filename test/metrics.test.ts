import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY_FIELD, intOf, rangeKeys, rangeStats } from '../src/core/metrics';

test('o período termina no dia escolhido e atravessa a virada do mês', () => {
  assert.deepEqual(rangeKeys('2026-12-02', 4), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
});

test('média, mínima e máxima ignoram os dias sem leitura (sem zero falso)', () => {
  assert.deepEqual(rangeStats([40, undefined, 44, null, 42]), { avg: 42, min: 40, max: 44 });
  assert.equal(rangeStats([undefined, null]), null);
});

test('número do cartão: aceita separador de milhar; traço é falta de dado', () => {
  assert.equal(intOf('12.345'), 12345);
  assert.equal(intOf('2,100'), 2100);
  assert.equal(intOf('0'), 0);
  assert.equal(intOf('–'), undefined);
});

test('cada widget com histórico lê o campo do seu assunto', () => {
  const day = { date: '2026-12-02', hrv: 41, restingHr: 55, distanceM: 2200, totalKcal: 2100, activeKcal: 400, weightKg: 80 };
  assert.equal(DAY_FIELD.hrv(day), 41);
  assert.equal(DAY_FIELD.rhr(day), 55);
  assert.equal(DAY_FIELD.distance(day), 2200);
  assert.equal(DAY_FIELD.calories(day), 2100);
  assert.equal(DAY_FIELD.activeCal(day), 400);
  assert.equal(DAY_FIELD.weight(day), 80);
});
