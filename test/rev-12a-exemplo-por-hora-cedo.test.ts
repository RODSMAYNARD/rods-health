import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleHourly } from '../src/core/night';

/** Revisão de lógica de 2026-12-09, item 12a: reproduz o exemplo do revisor. */
// 12a. Exemplo de hoje antes das 7 h ainda mostra as horas que já passaram
test('passos por hora de exemplo antes das 7 h: o total cai nas horas que já passaram', () => {
  const h = sampleHourly(600, 5);
  assert.ok(h.reduce((a, b) => a + b, 0) > 0);
  assert.ok(h.slice(6).every((v) => v === 0));
});
