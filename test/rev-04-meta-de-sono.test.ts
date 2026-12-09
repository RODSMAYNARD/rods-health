import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Revisão de lógica de 2026-12-09, item 4: reproduz o exemplo do revisor. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
// 4. Prontidão sempre com a meta de sono da pessoa
test('prontidão e nota do sono: toda chamada nas telas passa a meta de sono', () => {
  const files = ['screens/metric.tsx', 'screens/index.tsx', 'catalog.tsx', 'screens/sleep.tsx'];
  for (const f of files) {
    for (const m of read(f).matchAll(/\b(readiness|sleepScore)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
      const args = m[2].split(',').length;
      assert.ok(m[1] === 'readiness' ? args >= 3 : args >= 2, `${f}: ${m[0]}`);
    }
  }
});
