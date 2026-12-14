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

import { clockTotals } from '../src/core/day24';

test('24 horas pequeno: sono e ativo de hoje até agora; dia passado sem passos por hora não inventa ativo', () => {
  const sel = '2026-12-14';
  const day0 = new Date(`${sel}T00:00:00`).getTime();
  const now = day0 + 15 * H; // 15:00
  const days = [
    { date: sel, stages: [{ s: 'deep' as const, a: day0 - H, b: day0 + 6 * H }, { s: 'awake' as const, a: day0 + 6 * H, b: day0 + 7 * H }] },
    { date: '2026-12-15', stages: [{ s: 'light' as const, a: day0 + 23 * H, b: day0 + 30 * H }] }, // hoje à noite: ainda no futuro
  ];
  const steps = Array.from({ length: 24 }, (_, h) => (h === 9 ? 3000 : h === 10 ? 6000 : 0));
  const t = clockTotals(days, { date: sel, stepsByHour: steps }, sel, now);
  assert.equal(t.sleepMin, 6 * 60); // 00:00–06:00 (antes da meia-noite e o acordado não contam)
  assert.equal(t.activeMin, 30 + 60);
  const past = clockTotals(days, { date: sel, stepsByHour: steps }, '2026-12-13', now);
  assert.equal(past.activeMin, null);
  assert.equal(past.sleepMin, 60); // a noite guardada no dia 14 começou 23:00 do dia 13: só essa 1 h entra no 13 (como no relógio)
});
