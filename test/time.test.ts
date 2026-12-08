import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, dayKey, startOfDay, valuesByDay } from '../src/core/time';
import { local } from './helpers';

test('fuso dos testes tem horário de verão (senão os testes de virada não provam nada)', () => {
  assert.notEqual(new Date(2026, 0, 15).getTimezoneOffset(), new Date(2026, 6, 15).getTimezoneOffset());
});

test('virada de horário de verão: somar dias não pula nem repete data', () => {
  for (const [from, to] of [[local(2026, 3, 7), '2026-03-09'], [local(2026, 10, 31), '2026-11-02']] as const) {
    assert.equal(dayKey(new Date(addDays(from, 2))), to);
    assert.equal(startOfDay(addDays(from, 2)), addDays(from, 2));
  }
});

test('agrupar por dia aguenta dezenas de milhares de registros e ignora valor ausente', () => {
  const rows = Array.from({ length: 100_000 }, (_, i) => ({ t: local(2026, 6, 10, 12) + i, v: i ? 98 : undefined }));
  const t = performance.now();
  const g = valuesByDay(rows, (r) => r.t, (r) => r.v);
  assert.ok(performance.now() - t < 1500);
  assert.equal(g.get('2026-06-10')!.length, 99_999);
});
