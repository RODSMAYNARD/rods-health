import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hcSleepSamples, hkSleepSamples, sleepDays } from '../src/core/sleep';
import type { SleepSample } from '../src/core/sleep';
import type { SleepStageName } from '../src/core/types';
import { iso, local } from './helpers';

const W = { firstDay: '2026-01-01', lastDay: '2026-12-31', stagesFrom: '2026-01-01' };
const s = (a: number, b: number, st: SleepStageName = 'light', src = 'watch'): SleepSample => ({ src, s: st, a, b });
const night = (src = 'watch') => s(local(2026, 6, 9, 22, 30), local(2026, 6, 10, 6, 30), 'light', src);
const only = (samples: SleepSample[], w = W) => { const d = sleepDays(samples, w); assert.equal(d.length, 1, JSON.stringify(d.map((x) => [x.date, x.sleepMin]))); return d[0]; };

test('iPhone: noite 22h30–06h30 partida em pedaços conta num dia só (o de acordar)', () => {
  const rows = [
    [local(2026, 6, 9, 22, 30), local(2026, 6, 9, 23, 20), 3], [local(2026, 6, 9, 23, 20), local(2026, 6, 9, 23, 55), 4],
    [local(2026, 6, 9, 23, 55), local(2026, 6, 10, 2, 0), 5], [local(2026, 6, 10, 2, 0), local(2026, 6, 10, 6, 30), 3],
  ].map(([a, b, value]) => ({ startDate: iso(a), endDate: iso(b), value, sourceRevision: { source: { bundleIdentifier: 'com.apple.health' } } }));
  const d = only(hkSleepSamples(rows));
  assert.equal(d.date, '2026-06-10');
  assert.equal(d.sleepMin, 480);
  assert.equal(d.bedtime, local(2026, 6, 9, 22, 30));
  assert.equal(d.wakeTime, local(2026, 6, 10, 6, 30));
});

test('Android: sessão sem estágios vira sono leve no dia de acordar', () => {
  const d = only(hcSleepSamples([{ startTime: iso(night().a), endTime: iso(night().b), metadata: { dataOrigin: 'a' } }]));
  assert.deepEqual([d.date, d.sleepMin, d.lightMin], ['2026-06-10', 480, 480]);
});

test('duas fontes sobrepostas viram uma (a com mais sono), sem somar', () => {
  // parcialmente sobrepostas: somar ou unir daria 9 h; vale a fonte de 8 h
  const d = only([s(local(2026, 6, 9, 22, 0), local(2026, 6, 10, 5, 0), 'light', 'celular'), s(local(2026, 6, 9, 23, 0), local(2026, 6, 10, 7, 0), 'light', 'relogio')]);
  assert.deepEqual([d.sleepMin, d.bedtime], [480, local(2026, 6, 9, 23, 0)]);
});

test('registros repetidos da MESMA fonte não contam em dobro', () => {
  const d = only([night(), night(), s(local(2026, 6, 10, 1, 0), local(2026, 6, 10, 2, 0))]);
  assert.equal(d.sleepMin, 480);
});

test('cochilo da tarde fica fora da noite', () => {
  const d = only([night(), s(local(2026, 6, 10, 14, 0), local(2026, 6, 10, 15, 0))]);
  assert.equal(d.sleepMin, 480);
  assert.equal(d.wakeTime, local(2026, 6, 10, 6, 30));
});

test('cochilo no começo da noite anterior não muda a hora de dormir', () => {
  const d = sleepDays([night(), s(local(2026, 6, 9, 18, 30), local(2026, 6, 9, 19, 30))], W).find((x) => x.date === '2026-06-10')!;
  assert.deepEqual([d.sleepMin, d.bedtime], [480, local(2026, 6, 9, 22, 30)]);
});

test('acordar 1 h de madrugada continua a mesma noite', () => {
  const d = only([s(local(2026, 6, 9, 23, 0), local(2026, 6, 10, 3, 0)), s(local(2026, 6, 10, 4, 0), local(2026, 6, 10, 7, 0))]);
  assert.equal(d.sleepMin, 420);
});

test('quem trabalha à noite: o sono de dia é o sono do dia', () => {
  const d = only([s(local(2026, 6, 10, 9, 0), local(2026, 6, 10, 16, 0))]);
  assert.deepEqual([d.date, d.sleepMin], ['2026-06-10', 420]);
});

test('horário de verão: a noite vale o tempo real (9 h na volta, 7 h na ida)', () => {
  assert.equal(only([s(local(2026, 10, 31, 22, 30), local(2026, 11, 1, 6, 30))]).sleepMin, 540);
  const spring = only([s(local(2026, 3, 7, 22, 30), local(2026, 3, 8, 6, 30))]);
  assert.deepEqual([spring.date, spring.sleepMin], ['2026-03-08', 420]);
});

test('só entram noites que terminam dentro da janela; a noite começada antes vem inteira', () => {
  const samples = [night(), s(local(2026, 6, 8, 22, 0), local(2026, 6, 9, 6, 0))];
  const d = only(samples, { ...W, firstDay: '2026-06-10' });
  assert.equal(d.sleepMin, 480);
});

test('período só acordado não vira noite', () => {
  assert.deepEqual(sleepDays([s(local(2026, 6, 10, 1, 0), local(2026, 6, 10, 2, 0), 'awake')], W), []);
});

test('estágios só nas noites recentes; "na cama" do iPhone não conta como sono', () => {
  assert.equal(only([night()], { ...W, stagesFrom: '2026-06-11' }).stages, undefined);
  assert.equal(only([night()]).stages!.length, 1);
  assert.deepEqual(hkSleepSamples([{ startDate: iso(night().a), endDate: iso(night().b), value: 0 }]), []);
});

test('empate entre fontes sempre dá a mesma resposta (a com mais estágios)', () => {
  const rich = [s(night().a, night().a + 3600000, 'deep', 'b'), s(night().a + 3600000, night().b, 'light', 'b')];
  for (const order of [[night('a'), ...rich], [...rich, night('a')]]) assert.equal(only(order).deepMin, 60);
});

test('noite interrompida por mais de 2 h de madrugada soma os dois pedaços', () => {
  const d = only([s(local(2026, 6, 9, 23, 0), local(2026, 6, 10, 2, 0)), s(local(2026, 6, 10, 4, 30), local(2026, 6, 10, 8, 0))]);
  assert.deepEqual([d.sleepMin, d.bedtime, d.wakeTime], [390, local(2026, 6, 9, 23, 0), local(2026, 6, 10, 8, 0)]);
});

test('cochilo no fim da manhã e cochilo do começo da noite continuam fora', () => {
  assert.equal(only([night(), s(local(2026, 6, 10, 9, 30), local(2026, 6, 10, 10, 30))]).sleepMin, 480);
  const d = sleepDays([night(), s(local(2026, 6, 9, 19, 0), local(2026, 6, 9, 20, 0))], W).find((x) => x.date === '2026-06-10')!;
  assert.equal(d.sleepMin, 480);
});

test('app que grava a noite inteira E os estágios: os estágios não somem', () => {
  const iph = (a: number, b: number, value: number) => ({ startDate: iso(a), endDate: iso(b), value });
  const d = only(hkSleepSamples([
    iph(local(2026, 6, 9, 23, 0), local(2026, 6, 10, 7, 0), 1),
    iph(local(2026, 6, 10, 0, 0), local(2026, 6, 10, 1, 0), 4), iph(local(2026, 6, 10, 3, 0), local(2026, 6, 10, 4, 0), 5),
  ]));
  assert.deepEqual([d.sleepMin, d.deepMin, d.remMin, d.lightMin], [480, 60, 60, 360]);
});

test('cochilo que termina depois das 22h não entra na noite que começa horas depois', () => {
  const d = sleepDays([s(local(2026, 6, 9, 20, 0), local(2026, 6, 9, 22, 15)), s(local(2026, 6, 10, 0, 30), local(2026, 6, 10, 7, 0))], W).find((x) => x.date === '2026-06-10')!;
  assert.deepEqual([d.sleepMin, d.bedtime], [390, local(2026, 6, 10, 0, 30)]);
});
