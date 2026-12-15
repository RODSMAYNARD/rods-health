import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DEFAULT_DASH, fullDefault, untouchedV7 } from '../src/core/dashboard';
import { DASH_V, normalizeSaved } from '../src/core/store';

// Rod (15/12): todos os widgets do painel ficam SEMPRE visíveis, com ou sem dado; quem não quiser tira em Editar painel.
const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const EIGHT = ['sleep', 'stress', 'heart', 'hrv', 'spo2', 'load', 'vo2', 'bp'];
const widgets = (d: { m: string }[]) => d.map((w) => w.m).filter((m) => EIGHT.includes(m));

test('dia sem leitura: a tela mostra a lista do painel inteira, sem filtro de dado', () => {
  const src = read('screens/index.tsx');
  assert.match(src, /const list = \(draft \?\? saved\) as WItem\[\];/);
  for (const f of ['screens/index.tsx', 'grid.tsx', 'catalog.tsx']) assert.doesNotMatch(read(f), /hasMetricData|hasDayData|hasDataFor/, f);
  assert.ok(!readdirSync(new URL('../src/core/', import.meta.url)).includes('presence.ts'));
});

test('Adicionar widget lista todas as métricas, com ou sem dado', () => {
  assert.match(read('grid.tsx'), /\{METRICS\.map\(row\)\}/);
});

test('painel padrão com os 8 widgets', () => {
  assert.deepEqual(DEFAULT_DASH.map((x) => x.m), EIGHT);
  assert.deepEqual(widgets(fullDefault()), EIGHT);
});

test('v7 salvo pelo app sem os widgets sem dado volta a ter os 8, no lugar padrão', () => {
  const auto = fullDefault().filter((w) => !['hrv', 'spo2', 'vo2', 'bp'].includes(w.m));
  assert.ok(untouchedV7(auto));
  const s = normalizeSaved({ dash: auto, layout: { order: ['__unified'], hidden: [], tileOrder: [], tileHidden: [], dashV: 7 } });
  assert.deepEqual(s.dash, fullDefault());
  assert.equal(s.layout.dashV, DASH_V);
});

test('v7 arrumado pela pessoa fica como ela montou; 24 horas tirado não volta', () => {
  const d = fullDefault();
  const moved = [d[1], d[0], ...d.slice(2)];
  assert.deepEqual(normalizeSaved({ dash: moved, layout: { order: [], hidden: [], tileOrder: [], tileHidden: [], dashV: 7 } }).dash, moved);
  const no24 = d.filter((w) => w.m !== 'day24' && w.m !== 'spo2');
  const back = normalizeSaved({ dash: no24, layout: { order: [], hidden: [], tileOrder: [], tileHidden: [], dashV: 7 } }).dash!;
  assert.deepEqual(widgets(back), EIGHT);
  assert.ok(!back.some((w) => w.m === 'day24'));
});

test('widget sem leitura: "–" e "Sem dados" em todas as variações, sem gráfico nem faixa típica', () => {
  const w = read('widgets.tsx');
  assert.match(w, /const s = s0\.noData \? noDataSpec\(s0\) : s0;/);
  const spec = w.slice(w.indexOf('export const noDataSpec'), w.indexOf('export function Widget'));
  assert.match(spec, /value: '–', sub: tr\('No data'\), noData: true/);
  for (const k of ['series', 'vital', 'unit', 'legend', 'stats', 'frac', 'zones']) assert.doesNotMatch(spec, new RegExp(`\\b${k}:`), k);
  // variações sem linha de estado (1, 6, 7, 9) mostram "Sem dados"
  assert.equal((w.match(/\{noLine\}/g) ?? []).length, 4);
  assert.match(w, /\(s\.status \|\| s\.noData\) && /);
});
