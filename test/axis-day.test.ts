import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayAxis, pctAxis } from '../src/core/axis';

test('FC: o eixo segue as leituras, nada acima de 100 é cortado (Rod, 15/12)', () => {
  const a = dayAxis([63, 87, 119]);
  assert.deepEqual([a.lo, a.hi], [50, 130]);
  assert.deepEqual(a.ticks, [50, 60, 70, 80, 90, 100, 110, 120, 130]);
});

test('FC baixa de madrugada: o eixo desce junto e encolhe o teto', () => {
  const a = dayAxis([38, 52]);
  assert.deepEqual([a.lo, a.hi], [30, 60]);
});

test('FC de treino: passo de 20 quando a faixa é grande', () => {
  assert.deepEqual(dayAxis([55, 178]).ticks, [40, 60, 80, 100, 120, 140, 160, 180, 200]);
});

test('SpO2: teto em 100% e piso que desce até a menor leitura', () => {
  assert.deepEqual(pctAxis([94, 99]).ticks, [90, 95, 100]);
  assert.deepEqual([pctAxis([80, 99]).lo, pctAxis([80, 99]).hi], [75, 100]);
  assert.deepEqual([pctAxis([100]).lo, pctAxis([100]).hi], [90, 100]);
});

test('sem leitura: sem marcas, sem número inventado', () => {
  assert.deepEqual(dayAxis([]).ticks, []);
  assert.deepEqual(pctAxis([]).ticks, []);
});
