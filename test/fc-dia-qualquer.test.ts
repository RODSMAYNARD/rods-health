import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleDayHr } from '../src/core/night';

// Gráfico do dia da FC em qualquer dia, não só hoje (Rod, 2026-12-09)
const s0 = new Date(2026, 11, 8).getTime(), s1 = new Date(2026, 11, 9).getTime();
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

test('exemplo de FC do dia cobre 00–24 h a cada 5 min', () => {
  const pts = sampleDayHr(s0, s1, 76);
  assert.equal(pts.length, 288);
  assert.equal(pts[0].t, s0);
  assert.ok(pts[pts.length - 1].t < s1);
});

test('média do exemplo bate com a média do dia (número de cima = linha)', () => {
  assert.ok(Math.abs(mean(sampleDayHr(s0, s1, 76).map((p) => p.v)) - 76) < 1);
  assert.ok(Math.abs(mean(sampleDayHr(s0, s1, 64).map((p) => p.v)) - 64) < 1);
});

test('dormindo é mais baixo que o treino da tarde e o exemplo não muda a cada tela', () => {
  const pts = sampleDayHr(s0, s1, 76);
  const at = (h: number) => pts.filter((p) => new Date(p.t).getHours() === h).map((p) => p.v);
  assert.ok(mean(at(3)) < mean(at(18)) - 30);
  assert.deepEqual(sampleDayHr(s0, s1, 76), pts);
});

test('hoje para na hora de agora', () => {
  const now = new Date(2026, 11, 8, 10, 2).getTime();
  const pts = sampleDayHr(s0, s1, 76, now);
  assert.ok(pts[pts.length - 1].t <= now);
  assert.equal(pts.length, 121);
});
