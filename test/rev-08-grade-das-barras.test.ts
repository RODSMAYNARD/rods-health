import assert from 'node:assert/strict';
import { test } from 'node:test';
import { niceScale } from '../src/core/axis';

/** Revisão de lógica de 2026-12-09, item 8: reproduz o exemplo do revisor. */
// 8. Barras a partir do zero: grade com poucas linhas, mesmo com semanas parecidas
test('eixo de barras com valores próximos (57 a 60): no máximo 6 linhas de grade', () => {
  const s = niceScale(57, 60, { bar: true });
  assert.equal(s.lo, 0);
  assert.ok(s.ticks.length <= 6, `${s.ticks.length} linhas`);
  assert.ok(s.hi >= 60);
  const l = niceScale(57, 60, {});
  assert.ok(l.lo <= 57 && l.hi >= 60 && l.ticks.length <= 8);
});
