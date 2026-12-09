import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Revisão de lógica de 2026-12-09, item 12b: reproduz o exemplo do revisor. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
// 12b. "Noite passada" só quando é a noite do dia escolhido
test('título da noite: não diz "Last night" fixo', () => {
  const s = read('screens/metric.tsx');
  const fixed = [...s.matchAll(/\{tr\('Last night'\)\}/g)].length;
  assert.equal(fixed, 0, `${fixed} títulos fixos`);
});

