import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { axisLabels } from '../src/core/axis';

// Rod, 15/12 (APK): no gráfico "24 horas" o sono começa 21:22 e o eixo mostrava "21:2200:00".
const H = 3600e3;
const va = Date.UTC(2026, 11, 14, 21, 22), vb = Date.UTC(2026, 11, 15, 12, 49);
const w = 320, W = 34;
const X = (t: number) => ((t - va) / (vb - va)) * w;
const full = Date.UTC(2026, 11, 15, 0, 0);
const ticks = [va, full, full + 3 * H, full + 6 * H, full + 9 * H, full + 12 * H, vb];
const overlaps = (ls: { left: number }[]) => ls.some((l, i) => i > 0 && l.left < ls[i - 1].left + W);

test('a regra antiga (só tirava marca a menos de 40 px da borda) deixava 21:22 e 00:00 encostados', () => {
  const old = ticks.filter((t, i, arr) => i === 0 || i === arr.length - 1 || (X(t) > 40 && X(t) < w - 40))
    .map((t, i, arr) => ({ left: i === 0 ? 0 : i === arr.length - 1 ? w - W : Math.max(0, Math.min(w - W, X(t) - W / 2)) }));
  assert.ok(overlaps(old) || old[1].left < W + 6, 'o caso do Rod precisa reproduzir o problema');
});

test('nenhum rótulo encosta em outro, e início e fim do trecho sempre aparecem', () => {
  const ls = axisLabels(ticks, X, w, W);
  assert.equal(ls[0].t, va);
  assert.equal(ls.at(-1)!.t, vb);
  for (let i = 1; i < ls.length; i++) assert.ok(ls[i].left >= ls[i - 1].left + W + 6, `rótulo ${i} encosta no anterior`);
});

test('marca a menos de uma largura de rótulo do início ou do fim some', () => {
  const ls = axisLabels(ticks, X, w, W);
  assert.ok(!ls.some((l) => l.t === full), '00:00 fica a ~8 px do 21:22 e não pode aparecer');
});

test('trecho que começa numa hora cheia: as marcas do meio continuam', () => {
  const a = Date.UTC(2026, 11, 15, 0, 0), b = a + 24 * H;
  const t = Array.from({ length: 5 }, (_, i) => a + i * 6 * H);
  const ls = axisLabels(t, (x) => ((x - a) / (b - a)) * w, w, W);
  assert.equal(ls.length, 5);
});

test('todos os gráficos de série usam a regra e rótulos de tamanho fixo', () => {
  const src = readFileSync(new URL('../src/kit.tsx', import.meta.url), 'utf8');
  assert.equal((src.match(/axisLabels\(/g) ?? []).length, 4, 'Hypnogram, DayChart, CumulativeLine e DayReadings');
  assert.doesNotMatch(src, /X\(t\) > 40 && X\(t\) < w - 40/);
});
