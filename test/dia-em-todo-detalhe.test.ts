import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Rod, 2026-12-12: "no detalhe de TODO card aparecem as informações do dia (e da hora) visto". A reversão a6c0bae (09/12)
// tirou os gráficos do dia do Tempo ativo e da Hidratação sem ninguém perceber; este teste trava isso.
const src = readFileSync(new URL('../src/screens/metric.tsx', import.meta.url), 'utf8');

test('Tempo ativo e Hidratação têm gráfico do dia', () => {
  assert.match(src, /kind="exercise" field="exerciseMin"/);
  assert.match(src, /<WaterDay h=\{h\} \/>/);
});

test('todo detalhe mostra a fonte e a hora do dado', () => {
  assert.match(src, /<SourceLine h=\{h\} kind=\{SOURCE_KIND\[id\]\}/);
  assert.match(src, /<SourceLine h=\{h\} text=/); // pressão
});

test('métrica sem gráfico do dia diz quando é a leitura mostrada', () => {
  assert.match(src, /No reading on this day\. Showing the latest, from/);
});
