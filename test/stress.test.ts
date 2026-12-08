import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stateOf, stressSummary, stressValue, slotTime, fmtMinutes, rangeSummary, shiftDay } from '../src/core/stress';

const day = (entries: Record<number, number>) => { const v = new Array(48).fill(0); for (const [k, x] of Object.entries(entries)) v[Number(k)] = x; return v; };

test('estados nos mesmos limites do Gadgetbridge para esta pulseira (1, 30, 60, 80)', () => {
  assert.deepEqual([0, 1, 29, 30, 59, 60, 79, 80].map(stateOf), [undefined, 0, 0, 1, 1, 2, 2, 3]);
});

test('resumo do dia: cada leitura vale 30 min; sem leitura não entra na média', () => {
  const s = stressSummary(day({ 0: 33, 1: 61, 2: 20, 5: 46 }));
  assert.deepEqual(s.minutes, [30, 60, 30, 0]);
  assert.equal(s.avg, 40);
  assert.deepEqual(s.last, { slot: 5, value: 46 });
  assert.equal(s.count, 4);
  assert.equal(stressSummary(day({})).avg, undefined);
});

test('valor do cartão: última leitura, média do dia ou média dos últimos 60 min', () => {
  const v = day({ 2: 20, 4: 40, 5: 61 });
  assert.equal(stressValue(v, undefined), 61);
  assert.equal(stressValue(v, 'Daily average'), 40);
  assert.equal(stressValue(v, 'Average of the last 30 minutes'), 61);
  assert.equal(stressValue(v, 'Average of the last 60 minutes'), 51);
  assert.equal(stressValue(day({}), 'Daily average'), undefined);
});

test('horário do bloco e duração escrita', () => {
  assert.equal(slotTime(0), '00:00');
  assert.equal(slotTime(39), '19:30');
  assert.equal(fmtMinutes(0), '-');
  assert.equal(fmtMinutes(30), '30min');
  assert.equal(fmtMinutes(590), '9h 50min');
  assert.equal(fmtMinutes(1080), '18h');
});

test('semana: média por dia COM leitura, e dia sem leitura fica vazio', () => {
  const r = rangeSummary([{ date: '2026-12-07', values: day({ 0: 33, 1: 33 }) }, { date: '2026-12-05', values: day({ 0: 70 }) }], ['2026-12-05', '2026-12-06', '2026-12-07']);
  assert.deepEqual(r.days.map((d) => [d.date, d.avg, d.minutes]), [
    ['2026-12-05', 70, [0, 0, 30, 0]], ['2026-12-06', undefined, [0, 0, 0, 0]], ['2026-12-07', 33, [0, 60, 0, 0]],
  ]);
  assert.deepEqual(r.minutes, [0, 30, 15, 0]);
});

test('navegação: um mês antes de 31/03 é 28/02, e não passa de hoje', () => {
  assert.equal(shiftDay('2027-03-31', 'm', -1, '2027-04-30'), '2027-02-28');
  assert.equal(shiftDay('2026-12-02', 'w', -1, '2026-12-08'), '2026-11-25');
  assert.equal(shiftDay('2026-12-07', 'w', 1, '2026-12-08'), '2026-12-08');
});
