import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Rod (15/12): os detalhes da Saúde usam a MESMA faixa de dias (bolinhas) da tela inicial da Saúde, não "‹ dia ›".
const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('a faixa de dias é um componente só, usado pela tela inicial da Saúde', () => {
  assert.match(read('dayNav.tsx'), /export function DayStrip[\s\S]*<DateScroller/);
  assert.match(read('screens/index.tsx'), /<DayStrip h=\{h\} \/>/);
});

test('o seletor dos detalhes é a faixa da tela inicial, sem as setas', () => {
  const nav = read('dayNav.tsx');
  assert.match(nav.slice(nav.indexOf('export function DayNav')), /<DayStrip /);
  assert.doesNotMatch(nav, /DayBar/);
});

test('Sono, Coração, Atividade, 24 horas e métricas usam o DayNav', () => {
  for (const f of ['sleep', 'heart', 'activity', 'day24', 'metric']) {
    const src = read(`screens/${f}.tsx`);
    assert.match(src, /<DayNav h=\{h\} \/>/, f);
    assert.doesNotMatch(src, /<DayBar /, f);
  }
});

test('linha acima da faixa: só dia e mês curto ("30 nov"), sem "Vendo segunda, 30 de …"', () => {
  const nav = read('dayNav.tsx');
  assert.match(nav, /<DayLine date=\{sel\}/);
  assert.doesNotMatch(nav, /DayHeader|weekday: 'long'/);
  assert.match(nav, /\$\{d\.getDate\(\)\} \$\{d\.toLocaleDateString\(loc, \{ month: 'short' \}\)\.replace\('\.', ''\)\}/);
  // o mesmo cálculo dá "30 nov" em português e "30 Nov" em inglês
  const d = new Date('2026-11-30T12:00:00');
  assert.equal(`${d.getDate()} ${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}`, '30 nov');
  assert.equal(`${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' }).replace('.', '')}`, '30 Nov');
});
