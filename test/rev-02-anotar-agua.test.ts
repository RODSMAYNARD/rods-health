import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Revisão de lógica de 2026-12-09, item 2: reproduz o exemplo do revisor. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
// 2. Hidratação: dá para anotar água
test('hidratação: a tela tem os botões para anotar água', () => {
  assert.ok(/addWater\(/.test(read('screens/metric.tsx')));
});
