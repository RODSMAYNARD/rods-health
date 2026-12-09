import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trainingLoad } from '../src/core/load';

/** Revisão de lógica de 2026-12-09, item 12c: reproduz o exemplo do revisor. */
const DAY = 86400000, now = Date.UTC(2026, 11, 9, 12);
// 12c. Quem volta depois de 4+ semanas parado não é "usuário novo"
test('carga: volta depois de pausa longa não pede "registre 3 semanas"', () => {
  const old = [60, 55, 50, 45, 40].map((d) => ({ at: now - d * DAY, title: 't', sets: 20 }));
  assert.equal(trainingLoad([...old, { at: now - DAY, title: 't', sets: 15 }], now).state, 'high');
  assert.equal(trainingLoad(old, now).state, 'low');
  assert.equal(trainingLoad([{ at: now - DAY, title: 't', sets: 15 }], now).state, 'base');
});
