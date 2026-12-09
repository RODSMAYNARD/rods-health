import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleSessions, trainingLoad } from '../src/core/load';
import { local } from './helpers';

/** Revisão de lógica de 2026-12-09, item 10: reproduz o exemplo do revisor. */
// 10. Exemplo: nem sempre "salto grande", e o mesmo conjunto em qualquer tela
test('treinos de exemplo: não ficam sempre acima do seguro e não dependem da hora em que foram gerados', () => {
  const today = local(2026, 12, 9, 8, 0);
  const endOf = (k: number) => local(2026, 12, 9 - k, 23, 59);
  const states = Array.from({ length: 40 }, (_, k) => trainingLoad(sampleSessions(today), endOf(k)).state);
  assert.ok(states.filter((s) => s === 'high').length === 0, `estados: ${states.join(',')}`);
  for (const k of [0, 3, 12]) {
    assert.deepEqual(trainingLoad(sampleSessions(endOf(k)), endOf(k)).acute, trainingLoad(sampleSessions(today), endOf(k)).acute, `dia -${k}`);
  }
});
