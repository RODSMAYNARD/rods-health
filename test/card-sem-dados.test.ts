import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { datesToCheck, seenOnSomeDay } from '../src/core/presence';

// Rod (15/12): card sem dado no dia NÃO some da home (parece erro). Fica com "–" e "Sem dados" se a métrica já teve
// leitura alguma vez; métrica que nunca teve dado continua só em "Adicionar widget".

test('dia sem leitura: a métrica que já teve dado em outro dia continua na home', () => {
  const dates = datesToCheck(['2026-12-13', '2026-12-14'], [], '2026-12-15');
  assert.equal(seenOnSomeDay(dates, (d) => d === '2026-12-13'), true);
});

test('métrica que nunca teve leitura fica fora da home', () => {
  assert.equal(seenOnSomeDay(datesToCheck(['2026-12-14'], [], '2026-12-15'), () => false), false);
});

test('estresse e pressão: conta a leitura num dia que não está na lista de dias do Health', () => {
  const dates = datesToCheck(['2026-12-14'], ['2026-12-10'], '2026-12-15');
  assert.deepEqual(dates, ['2026-12-15', '2026-12-14', '2026-12-10']);
  assert.equal(seenOnSomeDay(dates, (d) => d === '2026-12-10'), true);
});

test('a home decide pela métrica já vista, não pela leitura do dia', () => {
  const src = readFileSync(new URL('../src/screens/index.tsx', import.meta.url), 'utf8');
  const shows = src.slice(src.indexOf('const shows = '), src.indexOf('const list = '));
  assert.match(shows, /hasMetricData\(w\.m, ctx\)/);
  assert.doesNotMatch(shows, /hasDayData/);
});
