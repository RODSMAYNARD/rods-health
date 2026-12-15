// O gráfico do card vai no horário real: às 21:23 nada pode aparecer depois das 21:23 (Rod, 14/12).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayCurve, hoursCurve } from '../src/core/curve';

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();

test('cada leitura fica na sua hora, não esticada até as 24', () => {
  const c = dayCurve([{ t: at(0), v: 60 }, { t: at(6), v: 62 }, { t: at(6, 5), v: 64 }], '2026-12-14', at(21, 23))!;
  assert.deepEqual(c.data, [60, 62, 64]);
  assert.equal(c.at[0], 0);
  assert.equal(c.at[1], 0.25);
  assert.ok(c.at[2] < 0.26);
});

test('leitura no futuro fica de fora', () => {
  const c = dayCurve([{ t: at(20), v: 60 }, { t: at(21), v: 70 }, { t: at(23), v: 99 }], '2026-12-14', at(21, 23))!;
  assert.deepEqual(c.data, [60, 70]);
});

test('intervalo sem leitura não é ligado por linha', () => {
  const c = dayCurve([{ t: at(1), v: 60 }, { t: at(1, 5), v: 61 }, { t: at(9), v: 80 }, { t: at(9, 5), v: 81 }], '2026-12-14', at(21))!;
  assert.deepEqual(c.cuts, [2]);
});

test('sem leitura no dia, sem gráfico', () => {
  assert.equal(dayCurve([], '2026-12-14', at(21)), undefined);
  assert.equal(dayCurve(null, '2026-12-14', at(21)), undefined);
  assert.equal(hoursCurve(null, '2026-12-14', at(21)), undefined);
  assert.equal(hoursCurve(new Array(24).fill(0), '2026-12-14', at(21)), undefined);
});

test('passos acumulados param na hora atual', () => {
  const hours = new Array(24).fill(0); hours[8] = 100; hours[21] = 50;
  const c = hoursCurve(hours, '2026-12-14', at(21, 30))!;
  assert.equal(c.data.at(-1), 150);
  assert.equal(c.at.at(-1), 21.5 / 24);
});

test('dia passado vai até o fim do dia', () => {
  const hours = new Array(24).fill(0); hours[8] = 100;
  const c = hoursCurve(hours, '2026-12-11', at(21))!;
  assert.equal(c.at.at(-1), 1);
});

test('leituras espaçadas (SpO2 de hora em hora) seguem ligadas com o intervalo maior', () => {
  const c = dayCurve([{ t: at(1), v: 97 }, { t: at(2), v: 98 }], '2026-12-14', at(21), 90 * 60000)!;
  assert.deepEqual(c.cuts, []);
});

// Rod, 14/12: a pulseira só era lida quando a tela abria; "sincronizar" não a lia.
import { bandDue } from '../src/core/band';

test('sincronizar na mão lê a pulseira na hora, mesmo tendo acabado de ler', () => {
  assert.equal(bandDue({ now: 1000, ok: 999, failed: 0, force: true }), true);
});

test('sozinho, relê depois de 5 minutos; depois de falhar, em 1 minuto', () => {
  const m = 60000, now = 100 * m;
  assert.equal(bandDue({ now, ok: now - 4 * m, failed: 0, force: false }), false);
  assert.equal(bandDue({ now, ok: now - 6 * m, failed: 0, force: false }), true);
  assert.equal(bandDue({ now, ok: 0, failed: now - 30000, force: false }), false);
  assert.equal(bandDue({ now, ok: 0, failed: now - 2 * m, force: false }), true);
});
