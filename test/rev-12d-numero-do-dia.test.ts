import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headlineDay } from '../src/core/detail';

/** Revisão de lógica de 2026-12-09, item 12d: reproduz o exemplo do revisor. */
// 12d. O número grande é do dia escolhido (salvo métrica medida de vez em quando)
test('número grande da tela: do dia escolhido; o último antes dele só em métrica esparsa', () => {
  const days = [{ date: '2026-12-07', v: 5 }, { date: '2026-12-08' }, { date: '2026-12-09', v: 7 }] as { date: string; v?: number }[];
  assert.equal(headlineDay(days, '2026-12-08', (d) => d.v, false), undefined);
  assert.equal(headlineDay(days, '2026-12-08', (d) => d.v, true)?.date, '2026-12-07');
  assert.equal(headlineDay(days, '2026-12-09', (d) => d.v, false)?.date, '2026-12-09');
});
