import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucketHours } from '../src/core/night';
import { dayBounds } from '../src/core/time';

/** Revisão de lógica de 2026-12-09, item 11: reproduz o exemplo do revisor. */
// 11. Horário de verão: dia de 23 h e hora repetida
test('horário de verão: o dia tem 23 h e a hora repetida soma em vez de sobrescrever', () => {
  const old = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const [a, b] = dayBounds('2026-03-08');
    assert.equal((b - a) / 3600000, 23);
    const [c, d] = dayBounds('2026-11-01');
    assert.equal((d - c) / 3600000, 25);
    // 01:00 aparece duas vezes em 01/11 (antes e depois de voltar o relógio)
    const out = bucketHours([{ t: c + 3600000, v: 100 }, { t: c + 2 * 3600000, v: 50 }, { t: d + 1000, v: 999 }], c, d);
    assert.equal(out[1], 150);
    assert.equal(out.reduce((x, y) => x + y, 0), 150);
  } finally { process.env.TZ = old; }
});
