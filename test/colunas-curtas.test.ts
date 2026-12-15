import test from 'node:test';
import assert from 'node:assert/strict';
import { packColumns } from '../src/core/dashboard';

// Rod, 15/12: no painel padrão a esquerda (Sono, Frequência altos) crescia e o "24 horas" ia para baixo dela, com a direita vazia.
const H: Record<string, number> = { sleep: 230, stress: 150, heart: 230, hrv: 150, spo2: 150, load: 150, vo2: 210, bp: 150, day24: 230 };
const ids = Object.keys(H);

test('cada card vai para a coluna mais curta: as duas terminam perto', () => {
  const [l, r] = packColumns(ids, (id) => H[id]);
  const sum = (c: string[]) => c.reduce((a, id) => a + H[id] + 12, 0);
  assert.ok(Math.abs(sum(l) - sum(r)) <= 230, `diferença ${sum(l) - sum(r)}`);
  assert.ok(r.includes('day24'), 'o 24 horas vai para a direita');
});

test('a ordem da lista se mantém dentro de cada coluna', () => {
  const [l, r] = packColumns(ids, (id) => H[id]);
  for (const c of [l, r]) assert.deepEqual(c, [...c].sort((a, b) => ids.indexOf(a) - ids.indexOf(b)));
});

test('sem as alturas (primeiro desenho) alterna esquerda/direita', () => {
  const [l, r] = packColumns(ids, () => undefined);
  assert.deepEqual(l, ids.filter((_, k) => k % 2 === 0));
  assert.deepEqual(r, ids.filter((_, k) => k % 2 === 1));
});

test('card escondido (altura 0) não empurra a coluna', () => {
  const [l, r] = packColumns(['a', 'x', 'b'], (id) => (id === 'x' ? 0 : 100));
  assert.deepEqual(l, ['a']);
  assert.deepEqual(r, ['x', 'b']); // o escondido não conta: 'b' ainda vai para a coluna vazia
});
