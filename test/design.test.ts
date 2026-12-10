import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * Trava do design system (Rod, 2026-12-09): as telas da Saúde só montam peças do kit.
 * Desenho (react-native-svg) mora no kit e nos arquivos de componentes, nunca em src/screens.
 * Cor solta (#rrggbb) nas telas não pode crescer: cor nova vai para MC / STAGE_COLOR no kit.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const screens = readdirSync(join(SRC, 'screens')).filter((f) => f.endsWith('.tsx'));
const read = (f: string) => readFileSync(join(SRC, 'screens', f), 'utf8');

test('telas não desenham por conta própria (sem react-native-svg em src/screens)', () => {
  const bad = screens.filter((f) => /from ['"]react-native-svg['"]/.test(read(f)));
  assert.deepEqual(bad, [], `Desenho fora do kit: ${bad.join(', ')}. Use/estenda um componente do kit.tsx.`);
});

// Contagem atual de cores soltas por tela (2026-12-09). Só pode DIMINUIR.
const HEX_MAX: Record<string, number> = {}; // zerado em 2026-12-09: toda cor vem do kit
test('telas não ganham cor solta nova (use MC / STAGE_COLOR / colors)', () => {
  for (const f of screens) {
    const n = (read(f).match(/['"]#[0-9A-Fa-f]{6}['"]/g) ?? []).length;
    assert.ok(n <= (HEX_MAX[f] ?? 0), `${f}: ${n} cores soltas (máx. ${HEX_MAX[f] ?? 0}). Mova a cor para o kit.`);
  }
});

test('barras do kit têm o canto arredondado do design (rx ou caminho com curva)', () => {
  const kit = readFileSync(join(SRC, 'kit.tsx'), 'utf8');
  const start = kit.indexOf('export function TrendChart('), end = kit.indexOf('\n}\n', start);
  const chart = kit.slice(start, end);
  const bars = chart.match(/<Rect[^>]*width=\{slot \* 0\.64\}[^>]*>/g) ?? [];
  for (const b of bars) assert.match(b, /rx=/, `Barra sem canto arredondado: ${b.slice(0, 80)}`);
  if (/parts/.test(chart)) assert.ok(chart.includes('Q${bx},${top}'), 'Barra empilhada sem canto arredondado no topo');
});

test('número grande e Mín./Média/Máx. vêm do kit (BigNum, MinAvgMax), nunca de peça local', () => {
  for (const f of screens) {
    const src = read(f);
    assert.ok(!/function (BigNum|Stat|StatCol)\(/.test(src), `${f}: peça local de número; use BigNum/MinAvgMax do kit`);
  }
});

test('cor de status vem do tema (STATUS_COLOR = colors.success/warn/danger)', () => {
  const kit = readFileSync(join(SRC, 'kit.tsx'), 'utf8');
  assert.match(kit, /STATUS_COLOR = \{ get ok\(\) \{ return colors\.success; \}/);
});

test('texto pequeno nunca em colors.faint (contraste abaixo de 4,5)', () => {
  for (const f of ['kit.tsx', 'widgets.tsx', 'grid.tsx', 'editor.tsx', ...screens.map((s) => join('screens', s))]) {
    const src = readFileSync(join(SRC, f), 'utf8');
    const bad = src.match(/style=\{\{[^}]*(fontSize: 1[0-3][^}]*color: [^}]*colors\.faint|color: [^}]*colors\.faint[^}]*fontSize: 1[0-3])[^}]*\}\}/g) ?? [];
    assert.equal(bad.length, 0, `${f}: texto pequeno em faint: ${bad[0]?.slice(0, 90)}`);
  }
});

test('gráficos das telas: PeriodChart/DayChart; TrendChart só nas barras empilhadas por estágio do Sono; DayLine fora', () => {
  for (const f of [...screens, '../stressCard.tsx']) {
    const src = read(f);
    assert.ok(!src.includes('<DayLine'), `${f}: use DayChart`);
    const trend = (src.match(/<TrendChart/g) ?? []).length;
    assert.ok(trend <= (f === 'sleep.tsx' ? 1 : 0), `${f}: ${trend} TrendChart; use PeriodChart`);
  }
});

test('telas de métrica fecham com AboutCard + Related e vazio com EmptyCard (peças do kit)', () => {
  for (const f of ['sleep.tsx', 'heart.tsx', 'activity.tsx']) {
    const src = read(f);
    assert.ok(src.includes('<AboutCard') && src.includes('<Related '), `${f}: sem Sobre/Relacionados`);
    assert.ok(src.includes('<EmptyCard'), `${f}: vazio sem EmptyCard`);
  }
  const metric = read('metric.tsx');
  assert.equal((metric.match(/<HTitle title="About"/g) ?? []).length, 0, 'metric.tsx: Sobre montado à mão; use AboutCard');
  assert.ok((metric.match(/<Related ids=/g) ?? []).length >= 4, 'metric.tsx: Prontidão, Carga, Pressão e detalhe precisam de Relacionados');
});
