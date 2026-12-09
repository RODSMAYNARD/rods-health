import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitDomain } from '../src/core/axis';

/** Revisão de lógica de 2026-12-09, item 9: reproduz o exemplo do revisor. */
// 9. A escala fixa abre para caber a leitura importante
test('escala da noite: uma queda de SpO2 para 80% cabe no gráfico', () => {
  assert.deepEqual(fitDomain([80, 96, 98], [85, 100]), [78, 100]);
  assert.deepEqual(fitDomain([95, 97], [85, 100]), [85, 100]);
  assert.deepEqual(fitDomain([14, 30], [10, 25]), [10, 32]);
});
