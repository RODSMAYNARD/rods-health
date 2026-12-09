import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayAdvice } from '../src/core/load';

/** Revisão de lógica de 2026-12-09, item 5: reproduz o exemplo do revisor. */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
// 5. Sem prontidão não há conselho inventado
test('decisão do dia: sem nota de prontidão = sem conselho', () => {
  assert.equal(dayAdvice(null, 'high'), null);
  assert.equal(dayAdvice(undefined, 'ok'), null);
  assert.equal(dayAdvice(80, 'high'), 'easy');
  assert.equal(dayAdvice(80, 'ok'), 'push');
});

// 5. Tela da carga: o rótulo da prontidão é o da decisão e o toque abre a tela da Prontidão
test('tela da carga: sem rótulo antigo da prontidão e o toque abre a Prontidão', () => {
  const s = read('screens/metric.tsx');
  const load = s.slice(s.indexOf('function LoadMetric'));
  assert.ok(!/ready\.label/.test(load), 'usa ready.label (rótulo antigo)');
  assert.ok(/id: 'readiness'/.test(load), 'o toque não abre a tela da Prontidão');
});
