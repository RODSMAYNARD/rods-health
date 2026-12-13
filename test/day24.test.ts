import test from 'node:test';
import assert from 'node:assert/strict';
import { dayOverview } from '../src/core/day24';

const H = 3600e3;
const a = Date.UTC(2026, 11, 12, 10, 42), b = a + 24 * H;

test('24 horas: sono conta só as fases dormindo, cortadas na janela; acordado não conta', () => {
  const segs = [
    { s: 'light' as const, a: a - 2 * H, b: a + H }, // começou antes da janela: só 1 h conta
    { s: 'awake' as const, a: a + H, b: a + 2 * H },
    { s: 'deep' as const, a: a + 14 * H, b: a + 16 * H },
  ];
  const o = dayOverview(segs, [], a, b);
  assert.equal(o.totalMin, 1440);
  assert.equal(o.sleepMin, 180);
  assert.equal(o.activeMin, 0);
  assert.equal(o.stillMin, 1260);
});

test('24 horas: passos viram minutos ativos (100 por minuto, no máximo 60 por hora)', () => {
  const o = dayOverview([], [{ t: a + 2 * H, v: 3000 }, { t: a + 3 * H, v: 12000 }, { t: a + 4 * H, v: 0 }], a, b);
  assert.equal(o.activeMin, 30 + 60);
  assert.equal(o.sleepMin + o.activeMin + o.stillMin, o.totalMin);
});

test('24 horas: hora cortada pela janela conta só a parte de dentro', () => {
  const o = dayOverview([], [{ t: a - H / 2, v: 6000 }], a, b); // metade da hora antes da janela
  assert.equal(o.activeMin, 30);
});
