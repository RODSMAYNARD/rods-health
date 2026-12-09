import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nightLow } from '../src/core/night';

/** Revisão de lógica de 2026-12-09, item 7: reproduz o exemplo do revisor. */
// 7. O mínimo da noite é uma leitura de verdade: hora e valor batem com o gráfico
test('mínimo da noite: valor e hora da leitura mais baixa (bolinha em cima da linha)', () => {
  const pts = [62, 64, 55, 70, 50, 72, 66].map((v, i) => ({ t: i * 10, v }));
  const lo = nightLow(pts, 0, 60)!;
  assert.equal(lo.v, 50);
  assert.equal(lo.t, 40);
  assert.equal(pts.find((p) => p.t === lo.t)?.v, lo.v);
});
