import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardOf, UNIFIED } from '../src/core/dashboard';
import type { DashItem, HomeLayout } from '../src/core/types';

// Catálogo resumido: as métricas que o seletor "Adicionar widget" oferece (inclui 24 horas e Nota do sono)
const CATALOG = new Set(['sleep', 'stress', 'heart', 'hrv', 'spo2', 'load', 'vo2', 'bp', 'steps', 'day24', 'sleepScore']);
const known = (m: string) => CATALOG.has(m);
const DEFAULTS = [{ m: 'sleep', v: 2 }, { m: 'stress', v: 2 }, { m: 'heart', v: 2 }];
const layout = (p: Partial<HomeLayout> = {}): HomeLayout => ({ order: [], hidden: [], tileOrder: [], tileHidden: [], dashV: 5, ...p });

/** O que o Pronto faz: grava o rascunho e marca o painel como lista única. Depois a tela relê com dashboardOf. */
const afterDone = (draft: DashItem[]) => dashboardOf({ dash: draft, days: [], layout: layout({ order: [UNIFIED] }) }, known, DEFAULTS);

const start = (): DashItem[] => dashboardOf({ days: [], layout: layout() }, known, DEFAULTS);

test('Pronto: widget 24 horas adicionado continua no painel (bug do Rod, 14/12)', () => {
  const draft = [...start(), { id: 'n1', m: 'day24', v: 1 }];
  assert.deepEqual(afterDone(draft), draft);
});

test('Pronto: Nota do sono adicionada continua no painel', () => {
  const draft = [...start(), { id: 'n2', m: 'sleepScore', v: 2 }];
  assert.deepEqual(afterDone(draft), draft);
});

test('Pronto: remover, mover e trocar a variação ficam como no rascunho', () => {
  const s = start();
  const removed = s.filter((w) => w.m !== 'card:readiness');
  assert.deepEqual(afterDone(removed), removed);
  const moved = [s[3], ...s.slice(0, 3), ...s.slice(4)];
  assert.deepEqual(afterDone(moved), moved);
  const variant = s.map((w) => (w.m === 'heart' ? { ...w, v: 4 } : w));
  assert.deepEqual(afterDone(variant), variant);
});

test('métrica que saiu do catálogo some do painel salvo, sem buraco', () => {
  const draft = [...start(), { id: 'x', m: 'pai', v: 1 }];
  assert.deepEqual(afterDone(draft), draft.filter((w) => w.m !== 'pai'));
});

test('painel padrão continua sem a Nota do sono (o 24 horas pequeno entrou em 14/12)', () => {
  assert.ok(!start().some((w) => w.m === 'sleepScore'));
  assert.ok(start().some((w) => w.m === 'card:activity'));
});

// Pedido do Rod (14/12): o 24 horas pequeno já vem na home da Saúde, antes do card Metas.
import { DASH_V, normalizeSaved } from '../src/core/store';
import { DEFAULT_DASH } from '../src/core/dashboard';

const realDefault = () => dashboardOf({ days: [], layout: layout() }, known, DEFAULT_DASH);
const v5Saved = (dash: DashItem[]) => normalizeSaved({ dash, layout: { order: [UNIFIED], hidden: [], tileOrder: [], tileHidden: [], dashV: 5 } });
// painel que o app salvou sozinho na 1ª sincronização (v5): padrão sem o 24 horas, widgets sem dado já fora
const autoSaved = (): DashItem[] => realDefault().filter((w) => w.m !== 'day24' && w.m !== 'vo2');

// Rod (14/12, 2º pedido): o 24 horas vai para ANTES de "Esta semana vs a anterior", logo depois da grade de widgets.
const nextAfterDay24 = (d: DashItem[]) => d[d.findIndex((w) => w.m === 'day24') + 1]?.m;

test('painel padrão: 24 horas pequeno logo depois dos widgets, antes de Esta semana', () => {
  const d = realDefault();
  const i = d.findIndex((w) => w.m === 'day24');
  assert.ok(i > 0, 'sem 24 horas no padrão');
  assert.deepEqual(d[i], { id: 'd-day24', m: 'day24', v: 2 });
  assert.equal(d[i - 1].m, 'bp');
  assert.equal(nextAfterDay24(d), 'card:week');
});

test('painel salvo sem mexer (v5): ganha o 24 horas antes de Esta semana, uma vez', () => {
  const s = v5Saved(autoSaved());
  assert.equal(nextAfterDay24(s.dash!), 'card:week');
  assert.equal(s.layout.dashV, DASH_V);
});

// Quem abriu o link de teste do c0893ed pode ter salvo o painel v6, com o 24 horas antes de Metas
const v6Saved = (dash: DashItem[]) => normalizeSaved({ dash, layout: { order: [UNIFIED], hidden: [], tileOrder: [], tileHidden: [], dashV: 6 } });
const v6Auto = (): DashItem[] => {
  const base = autoSaved();
  const g = base.findIndex((w) => w.m === 'card:goals');
  return [...base.slice(0, g), { id: 'd-day24', m: 'day24', v: 2 }, ...base.slice(g)];
};

test('painel v6 sem mexer: o 24 horas passa para antes de Esta semana, uma vez', () => {
  const s = v6Saved(v6Auto());
  assert.equal(nextAfterDay24(s.dash!), 'card:week');
  assert.equal(s.dash!.filter((w) => w.m === 'day24').length, 1);
  assert.equal(s.layout.dashV, DASH_V);
  // v8 (Rod, 15/12): o widget que o app tinha tirado por falta de dado (VO₂) volta; o resto fica igual
  assert.deepEqual(s.dash!.filter((w) => w.m !== 'day24'), realDefault().filter((w) => w.m !== 'day24'));
});

test('painel v6 que a pessoa arrumou não muda', () => {
  const base = v6Auto();
  const moved = [base[2], base[0], base[1], ...base.slice(3)];
  const variant = base.map((w) => (w.m === 'day24' ? { ...w, v: 1 } : w));
  const added = [...base, { id: 'abc1234', m: 'steps', v: 2 }];
  const noCard = base.filter((w) => w.m !== 'card:insight');
  for (const d of [moved, variant, added, noCard]) assert.deepEqual(v6Saved(d).dash, d);
});

test('painel que a pessoa arrumou (v5) não muda', () => {
  const base = autoSaved();
  const moved = [base[2], base[0], base[1], ...base.slice(3)];
  const variant = base.map((w) => (w.m === 'heart' ? { ...w, v: 4 } : w));
  const added = [...base, { id: 'abc1234', m: 'steps', v: 2 }];
  const noCard = base.filter((w) => w.m !== 'card:week');
  for (const d of [moved, variant, added, noCard]) assert.deepEqual(v5Saved(d).dash, d);
});

test('tirou o 24 horas: não volta sozinho ao reabrir', () => {
  const removed = realDefault().filter((w) => w.m !== 'day24');
  for (const dashV of [6, 7]) {
    const s = normalizeSaved({ dash: removed, layout: { order: [UNIFIED], hidden: [], tileOrder: [], tileHidden: [], dashV } });
    assert.deepEqual(s.dash, removed);
  }
  const v6Removed = v6Auto().filter((w) => w.m !== 'day24');
  // o VO₂ que o app tinha escondido volta (v8); o 24 horas tirado continua fora
  assert.deepEqual(v6Saved(v6Removed).dash, removed);
  assert.deepEqual(afterDone(removed), removed);
});
