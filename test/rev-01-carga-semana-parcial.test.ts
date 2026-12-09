import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trainingLoad } from '../src/core/load';

/** Revisão de lógica de 2026-12-09, item 1: reproduz o exemplo do revisor. */
const DAY = 86400000, now = Date.UTC(2026, 11, 9, 12);
// 1. Carga crônica não pode contar a semana incompleta do 1º treino como semana cheia
test('carga: treino igual todo dia dá proporção 1,0 nas semanas 3 a 5 (usuário novo)', () => {
  for (const start of [21, 22, 25, 28, 34]) {
    const ss = Array.from({ length: start + 1 }, (_, d) => ({ at: now - d * DAY, title: 't', sets: 10 }));
    const l = trainingLoad(ss, now);
    assert.equal(l.ratio, 1, `começou há ${start} dias: proporção ${l.ratio}`);
    assert.equal(l.state, 'ok');
  }
});
