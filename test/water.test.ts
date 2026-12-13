import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logWater, waterHours } from '../src/core/water';

// Gráfico do dia da Hidratação (2026-12-09): cada anotação guarda a hora, para a barra por hora
const day = '2026-12-09';
const at = (h: number, m = 0) => new Date(2026, 11, 9, h, m).getTime();
const s0 = new Date(2026, 11, 9).getTime(), s1 = new Date(2026, 11, 10).getTime();

test('anotar água hoje guarda a hora de agora', () => {
  const log = logWater(undefined, day, 0.25, at(9, 30));
  assert.deepEqual(log[day], [[at(9, 30), 0.25]]);
});

test('anotar num dia passado guarda meio-dia desse dia', () => {
  const log = logWater(undefined, '2026-12-07', 0.5, at(9));
  assert.deepEqual(log['2026-12-07'], [[new Date(2026, 11, 7, 12).getTime(), 0.5]]);
});

test('−250 ml tira da anotação mais recente (nunca fica negativo)', () => {
  let log = logWater(undefined, day, 0.25, at(8));
  log = logWater(log, day, 0.5, at(14));
  log = logWater(log, day, -0.25, at(15));
  assert.deepEqual(log[day], [[at(8), 0.25], [at(14), 0.25]]);
  log = logWater(log, day, -0.25, at(15));
  log = logWater(log, day, -0.25, at(15));
  log = logWater(log, day, -0.25, at(15));
  assert.deepEqual(log[day], []);
});

test('ml por hora do dia', () => {
  let log = logWater(undefined, day, 0.25, at(8, 10));
  log = logWater(log, day, 0.5, at(8, 50));
  log = logWater(log, day, 0.25, at(14));
  const h = waterHours(log[day], s0, s1);
  assert.equal(h.length, 24);
  assert.equal(h[8], 750);
  assert.equal(h[14], 250);
  assert.equal(h.reduce((a, b) => a + b, 0), 1000);
});
