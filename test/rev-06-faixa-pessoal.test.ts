import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priorBase, usualRange } from '../src/core/detail';

/** Revisão de lógica de 2026-12-09, item 6: reproduz o exemplo do revisor. */
// 6. Card e tela usam o mesmo critério (faixa pessoal)
test('faixa pessoal: respiração 14 com média 16,5 está abaixo do seu normal; SpO2 94 com média 95 está dentro', () => {
  assert.deepEqual(usualRange(14, 16.5, 0.1).dir, 'below');
  assert.equal(usualRange(14, 16.5, 0.1).ok, false);
  assert.equal(usualRange(94, 95, 2, true).ok, true);
  const days = [10, 11, 12, 13].map((d) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, respRate: 16 + (d % 2) }));
  assert.equal(priorBase(days, '2026-12-13', (d) => d.respRate), 16.333333333333332);
  assert.equal(priorBase(days.slice(2), '2026-12-13', (d) => d.respRate), undefined);
});
