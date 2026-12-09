import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Revisão de lógica de 2026-12-09, item 3: reproduz o exemplo do revisor. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
// 3. Distância na unidade do perfil
test('distância: a tela não fixa km', () => {
  const s = read('screens/metric.tsx');
  const dist = s.slice(s.indexOf('  distance: {'), s.indexOf('  calories: {'));
  assert.ok(!/'km'|"km"/.test(dist), 'distância com km fixo');
});
