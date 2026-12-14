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

test('painel padrão continua sem 24 horas e sem Nota do sono', () => {
  assert.ok(!start().some((w) => w.m === 'day24' || w.m === 'sleepScore'));
  assert.ok(start().some((w) => w.m === 'card:activity'));
});
