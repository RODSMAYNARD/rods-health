import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAP, runs, upToNow } from '../src/core/gaps';
import { dayCurve } from '../src/core/curve';
import { GAP_MS, lines } from '../src/core/night';

// Rod (15/12): ficou ~20 min sem a pulseira (14h00 às 14h20) e a linha da FC passou contínua por cima. "É importante ser verdadeiro."
const day = '2026-12-15';
const at = (h: number, m: number) => new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime();
const every5 = (h0: number, m0: number, h1: number, m1: number) => {
  const out: { t: number; v: number }[] = [];
  for (let t = at(h0, m0); t <= at(h1, m1); t += 5 * 60000) out.push({ t, v: 80 });
  return out;
};
// FC de 5 em 5 min até 13h58, nada entre 13h58 e 14h22, e de novo de 5 em 5
const hr = [...every5(13, 3, 13, 58), ...every5(14, 22, 14, 52)];

test('FC: buraco de 13h58 a 14h22 vira dois trechos, não um', () => {
  const r = runs(hr, GAP.hr);
  assert.equal(r.length, 2);
  assert.equal(r[0].at(-1)!.t, at(13, 58));
  assert.equal(r[1][0].t, at(14, 22));
});

test('FC: uma leitura de 5 min que falhou sozinha não quebra (10 min), duas seguidas quebram (15 min)', () => {
  assert.equal(runs([{ t: at(10, 0), v: 1 }, { t: at(10, 10), v: 1 }], GAP.hr).length, 1);
  assert.equal(runs([{ t: at(10, 0), v: 1 }, { t: at(10, 15), v: 1 }], GAP.hr).length, 2);
});

test('card do dia (dayCurve): o buraco da FC corta a linha', () => {
  const c = dayCurve(hr, day, at(23, 0))!;
  assert.equal(c.cuts.length, 1);
  assert.equal(c.data.length, hr.length);
});

test('gráfico sobre o sono e o da noite usam a mesma regra', () => {
  assert.equal(GAP_MS.hr, GAP.hr);
  assert.equal(GAP_MS.spo2, GAP.spo2);
  assert.equal(lines(hr, GAP_MS.hr).length, 2);
});

test('SpO2, VFC, respiração e pressão (de hora em hora): faltou uma leitura, a linha quebra', () => {
  for (const k of ['spo2', 'hrv', 'resp', 'bp'] as const) {
    assert.equal(runs([{ t: at(1, 0), v: 1 }, { t: at(2, 0), v: 1 }], GAP[k]).length, 1, k);
    assert.equal(runs([{ t: at(1, 0), v: 1 }, { t: at(3, 0), v: 1 }], GAP[k]).length, 2, k);
  }
});

test('estresse (de 30 em 30 min): faltou uma leitura, a linha quebra', () => {
  assert.equal(runs([{ t: at(9, 0), v: 1 }, { t: at(9, 30), v: 1 }], GAP.stress).length, 1);
  assert.equal(runs([{ t: at(9, 0), v: 1 }, { t: at(10, 0), v: 1 }], GAP.stress).length, 2);
});

test('nada depois de agora: às 14h27 a leitura das 14h40 não aparece', () => {
  const pts = [{ t: at(14, 20), v: 90 }, { t: at(14, 25), v: 85 }, { t: at(14, 40), v: 83 }];
  assert.deepEqual(upToNow(pts, at(14, 27)).map((p) => p.t), [at(14, 20), at(14, 25)]);
});

test('gráfico do dia dos detalhes (DayChart): corta por agora e desenha trecho por trecho', () => {
  const src = readFileSync(new URL('../src/kit.tsx', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function DayChartBody'), src.indexOf('export function PeriodChart'));
  assert.match(body, /upToNow\(/);
  assert.match(body, /nightShape\(/);
  assert.doesNotMatch(body, /smooth\(vis\.map/);
});

test('cada gráfico do dia passa a lacuna do seu tipo', () => {
  const m = readFileSync(new URL('../src/screens/metric.tsx', import.meta.url), 'utf8');
  for (const k of ['spo2', 'resp', 'hrv']) assert.match(m, new RegExp(`gap=\\{GAP\\.${k}\\}`), k);
  assert.match(readFileSync(new URL('../src/stressCard.tsx', import.meta.url), 'utf8'), /gap=\{GAP\.stress\}/);
});

test('"Mais recente" da FC (Coração e detalhe da FC) só com leitura que já aconteceu', () => {
  assert.match(readFileSync(new URL('../src/screens/heart.tsx', import.meta.url), 'utf8'), /const pts = upToNow\(/);
  assert.match(readFileSync(new URL('../src/screens/metric.tsx', import.meta.url), 'utf8'), /const pts = live\.length > 1 \? upToNow\(live\) : read && upToNow\(read\);/);
});
