import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FetchResult } from '../src/core/merge';
import { createHealthStore, DASH_V, EMPTY_SAVED, normalizeSaved } from '../src/core/store';
import type { HealthPlatform } from '../src/core/store';
import { dayKey } from '../src/core/time';
import type { Saved } from '../src/core/types';
import { deferred, local, memoryKV } from './helpers';

const NOW = local(2026, 12, 7, 12);
const KEY = 'k';
const STORED: Saved = { ...EMPTY_SAVED, connected: true, days: [{ date: '2026-12-06', steps: 4000 }], syncedAt: 1, goals: { ...EMPTY_SAVED.goals, steps: 12000 } };
const stored = (s: Partial<Saved> = {}) => ({ [KEY]: JSON.stringify({ ...STORED, ...s }) });
const read = (steps: number, from = '2026-12-07'): FetchResult => ({
  reads: [{ group: 'steps', status: 'ok', from, to: '2026-12-07', days: [{ date: '2026-12-07', steps }] }],
  today: { date: '2026-12-07', hr: { status: 'ok', value: [] }, steps: { status: 'ok', value: [] } },
});
const platform = (over: Partial<HealthPlatform> = {}): HealthPlatform => ({ status: async () => 'ready', fetch: async () => read(1), ...over });
const make = (kv: ReturnType<typeof memoryKV>, p = platform()) => createHealthStore({ storage: kv, key: () => KEY, platform: p, now: () => NOW });
const disk = (kv: ReturnType<typeof memoryKV>): Saved => JSON.parse(kv.data.get(KEY)!);
const tick = () => new Promise((r) => setImmediate(r));

test('set() antes do load() não sobrescreve o histórico guardado', async () => {
  const gate = deferred<void>();
  const kv = memoryKV(stored(), { gate: gate.promise });
  const st = make(kv);
  const loading = st.ready();
  st.update({ writeWorkouts: false });
  st.update((s) => ({ goals: { ...s.goals, floors: 3 } }));
  await tick();
  assert.equal(kv.writes.length, 0, 'gravou antes de ler');
  gate.resolve();
  await loading; await st.flush();
  assert.deepEqual(disk(kv).days, STORED.days);
  assert.equal(disk(kv).writeWorkouts, false);
  assert.deepEqual([disk(kv).goals.steps, disk(kv).goals.floors], [12000, 3]);
});

test('quem chama ready() no meio da carga espera o valor guardado (treino salvo antes de abrir a Saúde)', async () => {
  const gate = deferred<void>();
  const st = make(memoryKV(stored(), { gate: gate.promise }));
  st.ready();
  let connected: boolean | null = null;
  const second = st.ready().then(() => { connected = st.get().connected; });
  await tick();
  assert.equal(connected, null);
  gate.resolve(); await second;
  assert.equal(connected, true);
});

test('se a leitura do aparelho falhar, não grava por cima', async () => {
  const kv = memoryKV(stored(), { failGet: true });
  const st = make(kv);
  await st.ready();
  st.update({ writeWorkouts: false }); await st.flush();
  assert.equal(kv.writes.length, 0);
});

test('sync() antes do load carrega primeiro', async () => {
  const kv = memoryKV(stored());
  const st = make(kv);
  await st.sync(); await st.flush();
  assert.deepEqual(disk(kv).days.map((d) => d.steps), [4000, 1]);
});

test('disconnect durante a sincronização deixa vazio', async () => {
  const gate = deferred<FetchResult>();
  const kv = memoryKV(stored({ sources: [{ id: 'x', name: 'X', kinds: [], lastMs: 1 }] }));
  const st = make(kv, platform({ fetch: () => gate.promise }));
  const run = st.sync();
  await tick();
  st.disconnect();
  gate.resolve(read(999)); await run; await st.flush();
  for (const s of [st.get(), disk(kv)]) {
    assert.deepEqual([s.connected, s.days, s.today, s.syncedAt, s.sources], [false, [], null, null, undefined]);
  }
});

test('desconectar e reconectar: só vale a leitura nova, mesmo que a velha termine depois', async () => {
  const gates = [deferred<FetchResult>(), deferred<FetchResult>()];
  let n = 0;
  const st = make(memoryKV(stored()), platform({ fetch: () => gates[n++].promise }));
  const old = st.sync(); await tick();
  st.disconnect(); st.update({ connected: true });
  const fresh = st.sync(); await tick();
  assert.equal(n, 2);
  gates[1].resolve(read(2)); await fresh;
  gates[0].resolve(read(999)); await old;
  assert.deepEqual(st.get().days.map((d) => d.steps), [2]);
});

test('mudança feita durante a sincronização sobrevive', async () => {
  const gate = deferred<FetchResult>();
  const st = make(memoryKV(stored()), platform({ fetch: () => gate.promise }));
  const run = st.sync(); await tick();
  st.update({ writeWorkouts: false });
  gate.resolve(read(1)); await run;
  assert.equal(st.get().writeWorkouts, false);
});

/** Períodos pedidos em cada leitura, em dias antes de hoje. */
async function windows(saved: Partial<Saved>, over: Partial<HealthPlatform> = {}) {
  const asked: number[] = [];
  const st = make(memoryKV(stored(saved)), platform({
    fetch: async (start) => { asked.push(Math.round((local(2026, 12, 7) - start) / 86400000)); return read(1, dayKey(new Date(start))); }, ...over,
  }));
  await st.sync();
  return asked;
}

test('histórico: 180 dias na 1ª vez e uma vez para corrigir o que o cálculo antigo gravou; depois 30', async () => {
  assert.deepEqual(await windows({ backfilledAt: null }), [180]);
  assert.deepEqual(await windows({ backfilledAt: 5 }), [180]);
  assert.deepEqual(await windows({ backfilledAt: 5, dataVersion: 2 }), [30]);
});

test('permissão devolvida: relê o histórico inteiro', async () => {
  const access = async () => ({ granted: new Set(['HeartRateVariabilityRmssd']) });
  assert.deepEqual(await windows({ backfilledAt: 5, dataVersion: 2, denied: ['hrv'] }, { access }), [180]);
});

test('180 dias sem nada útil: tenta de novo com 30', async () => {
  const asked: number[] = [];
  const st = make(memoryKV(stored({ backfilledAt: null })), platform({
    fetch: async () => { asked.push(1); return { ...read(1), reads: [{ group: 'steps', status: 'error' }] }; },
  }));
  await st.sync();
  assert.equal(asked.length, 2);
  assert.deepEqual(st.get().days, STORED.days);
});

test('dados antigos continuam legíveis e o formato novo também serve ao código antigo', () => {
  const old = { connected: true, days: [{ date: '2026-12-01', steps: 3 }], goals: { steps: 1 } };
  const s = normalizeSaved(old);
  assert.equal(s.goals.floors, EMPTY_SAVED.goals.floors);
  assert.equal(s.goals.steps, 1);
  assert.deepEqual(s.days, old.days);
  assert.deepEqual(normalizeSaved('lixo'), EMPTY_SAVED);
});

test('meta de distância: quem já tinha metas guardadas ganha 5 km; a escolhida é mantida', () => {
  const old = { steps: 12000, moveKcal: 500, exerciseMin: 30, sleepMin: 480, floors: 10 };
  assert.equal(normalizeSaved({ goals: old }).goals.distanceM, 5000);
  assert.equal(normalizeSaved({ goals: { ...old, distanceM: 8000 } }).goals.distanceM, 8000);
});

// Bug do Rod (14/12): o painel arrumado sumia ao reabrir o app. A tela aplicava a migração v5 antes de o store
// carregar (ainda com o layout vazio); o pedido ficava na fila e era aplicado por cima do painel lido do disco.
const PANEL = [{ id: 'c-activity', m: 'card:activity', v: 1 }, { id: 'n1', m: 'day24', v: 1 }];

test('painel salvo: antes de carregar a tela já vê o layout atual (não migra) e, depois, o painel continua', async () => {
  const gate = deferred<void>();
  const kv = memoryKV(stored({ dash: PANEL, layout: { order: ['__unified'], hidden: [], tileOrder: [], tileHidden: [], dashV: 5 } }), { gate: gate.promise });
  const st = make(kv);
  assert.equal(st.get().layout.dashV, DASH_V); // a tela abre antes do disco responder: não pode achar que é painel antigo
  const ready = st.ready();
  gate.resolve();
  await ready;
  assert.deepEqual(st.get().dash, PANEL);
  assert.deepEqual(st.get().layout.order, ['__unified']);
});

test('painel antigo (antes da v5) volta ao padrão uma vez, ao ler do disco', () => {
  const s = normalizeSaved({ dash: PANEL, layout: { order: ['__unified'], hidden: ['week'], tileOrder: [], tileHidden: [] } });
  assert.equal(s.dash, undefined);
  assert.deepEqual(s.layout, { order: [], hidden: [], tileOrder: [], tileHidden: [], dashV: DASH_V });
  const v5 = normalizeSaved({ dash: PANEL, layout: { order: ['__unified'], hidden: [], tileOrder: [], tileHidden: [], dashV: 5 } });
  assert.deepEqual(v5.dash, PANEL);
});
