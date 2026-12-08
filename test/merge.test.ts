import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyReads, commitSync, coverFrom, hasUsableData, mergeToday, PAST_DAYS, readAllPages, rollPast, runRead, visibleDays } from '../src/core/merge';
import type { FetchResult, GroupRead } from '../src/core/merge';
import { EMPTY_SAVED } from '../src/core/store';
import type { DayHealth, Group, Saved } from '../src/core/types';
import { local } from './helpers';

const END = local(2026, 12, 7, 12);
const ok = (group: Group, days: DayHealth[], from = '2026-11-07', to = '2026-12-07'): GroupRead => ({ group, status: 'ok', from, to, days });
const result = (reads: GroupRead[], extra: Partial<FetchResult> = {}): FetchResult => ({
  reads, today: { date: '2026-12-07', hr: { status: 'ok', value: [] }, steps: { status: 'ok', value: new Array(24).fill(0) } }, ...extra,
});

test('dia apagado na origem some depois da sincronização', () => {
  const out = applyReads([{ date: '2026-12-05', steps: 100 }, { date: '2026-12-06', steps: 200 }], [ok('steps', [{ date: '2026-12-06', steps: 200 }])], END);
  assert.deepEqual(out, [{ date: '2026-12-06', steps: 200 }]);
});

test('leitura de um tipo só troca os campos dele', () => {
  const out = applyReads([{ date: '2026-12-06', steps: 200, hrv: 50 }], [ok('steps', [])], END);
  assert.deepEqual(out, [{ date: '2026-12-06', hrv: 50 }]);
});

test('o que está fora do período lido fica como estava', () => {
  const out = applyReads([{ date: '2026-10-01', steps: 5 }], [ok('steps', [])], END);
  assert.deepEqual(out, [{ date: '2026-10-01', steps: 5 }]);
});

test('tipo sem permissão não congela o valor: some da tela, sem apagar o histórico guardado', () => {
  const old = [{ date: '2026-03-01', hrv: 40 }, { date: '2026-10-01', hrv: 40, steps: 5 }, { date: '2026-12-06', hrv: 50 }];
  assert.deepEqual(applyReads(old, [{ group: 'hrv', status: 'denied' }], END), old);
  assert.deepEqual(visibleDays(old, ['hrv']), [{ date: '2026-10-01', steps: 5 }]);
  assert.equal(visibleDays(old, []), old);
});

test('erro passageiro de leitura não apaga nada', () => {
  const old = [{ date: '2026-12-06', hrv: 50 }];
  assert.deepEqual(applyReads(old, [{ group: 'hrv', status: 'error' }], END), old);
});

test('guarda até 1 ano e estágios só das últimas noites', () => {
  const stages = [{ s: 'light' as const, a: 0, b: 1 }];
  const out = applyReads([{ date: '2025-01-01', steps: 1 }, { date: '2026-11-01', sleepMin: 400, stages }], [], END);
  assert.deepEqual(out, [{ date: '2026-11-01', sleepMin: 400 }]);
});

test('runRead: sem permissão nem chama a leitura; exceção é erro, nunca lista vazia', async () => {
  let called = false;
  assert.deepEqual(await runRead(new Set<string>(), 'Steps', async () => { called = true; return 1; }), { status: 'denied' });
  assert.equal(called, false);
  assert.deepEqual(await runRead(null, 'Steps', async () => { throw new Error('bloqueado'); }), { status: 'error' });
  assert.deepEqual(await runRead(new Set(['Steps']), 'Steps', async () => 1), { status: 'ok', value: 1 });
});

test('leitura paginada que bate no limite falha em vez de cortar calada', async () => {
  await assert.rejects(readAllPages(async () => ({ records: [1], pageToken: 'mais' }), 3));
  assert.deepEqual(await readAllPages(async (t) => (t ? { records: [2] } : { records: [1], pageToken: 'p' })), [1, 2]);
});

test('hoje: erro mantém o do mesmo dia; sem permissão limpa; dia novo não herda ontem', () => {
  const prev = { date: '2026-12-07', hr: [{ t: 1, bpm: 60 }], stepsByHour: new Array(24).fill(1) };
  const err = { date: '2026-12-07', hr: { status: 'error' as const }, steps: { status: 'denied' as const } };
  const out = mergeToday(prev, err);
  assert.deepEqual(out.hr, prev.hr);
  assert.deepEqual(out.stepsByHour, new Array(24).fill(0));
  assert.deepEqual(mergeToday({ ...prev, date: '2026-12-06' }, err).hr, []);
});

const prev: Saved = { ...EMPTY_SAVED, connected: true, syncedAt: 111, backfilledAt: null, sources: [{ id: 'x', name: 'X', kinds: [], lastMs: 1 }] };

test('com leitura falhando não diz que sincronizou, mas registra a tentativa e aplica o que veio', () => {
  const p = commitSync(prev, result([ok('steps', [{ date: '2026-12-07', steps: 9 }]), { group: 'hrv', status: 'error' }], { sources: [], sourcesComplete: false }), { endMs: END, want: 180 });
  assert.equal(p.syncedAt, 111);
  assert.equal(p.attemptAt, END);
  assert.equal(p.backfilledAt, null);
  assert.equal(p.dataVersion, undefined);
  assert.deepEqual(p.days, [{ date: '2026-12-07', steps: 9 }]);
  assert.deepEqual(p.sources, prev.sources);
});

test('sincronização limpa marca histórico, versão e o que está sem permissão', () => {
  const p = commitSync(prev, result([ok('steps', [{ date: '2026-12-07', steps: 9 }]), { group: 'hrv', status: 'denied' }], { sources: [], sourcesComplete: true }), { endMs: END, want: 180 });
  assert.deepEqual([p.syncedAt, p.backfilledAt, p.dataVersion], [END, END, 2]);
  assert.deepEqual(p.denied, ['hrv']);
  assert.deepEqual(p.sources, []);
});

test('hasUsableData: só vale leitura certa que trouxe algo', () => {
  assert.equal(hasUsableData(result([ok('steps', []), { group: 'hrv', status: 'error' }])), false);
  assert.equal(hasUsableData(result([ok('steps', [{ date: '2026-12-07', steps: 1 }])])), true);
});

test('Android: antes dos últimos 29 dias, vazio não prova que foi apagado (pode faltar a permissão de histórico)', () => {
  const [from, safe] = ['2026-06-10', '2026-11-08'];
  assert.equal(coverFrom(from, safe, []), safe);
  assert.equal(coverFrom(from, safe, [{ date: '2026-12-01' }]), safe);
  assert.equal(coverFrom(from, safe, [{ date: '2026-09-01' }, { date: '2026-08-01' }]), '2026-08-01');
  assert.equal(coverFrom('2026-11-20', safe, []), '2026-11-20');
});

test('um tipo que sempre falha não faz reler 180 dias para sempre', () => {
  let state: Saved = { ...prev };
  const r = result([ok('steps', [{ date: '2026-12-07', steps: 9 }]), { group: 'hrv', status: 'error' }]);
  for (let i = 0; i < 2; i++) state = { ...state, ...commitSync(state, r, { endMs: END, want: 180 }) };
  assert.deepEqual([state.backfilledAt, state.dataVersion], [null, undefined]);
  state = { ...state, ...commitSync(state, r, { endMs: END, want: 180 }) };
  assert.deepEqual([state.backfilledAt, state.dataVersion, state.syncedAt], [END, 2, 111]);
});

test('ao virar o dia, o detalhe de ontem vai para pastDays (até 7 dias, sem repetir)', () => {
  const day = (date: string, bpm = 60) => ({ date, hr: [{ t: 1, bpm }], stepsByHour: new Array(24).fill(0) });
  assert.equal(rollPast(undefined, day('2026-12-07'), '2026-12-07'), undefined);
  assert.deepEqual(rollPast(undefined, day('2026-12-06'), '2026-12-07')?.map((x) => x.date), ['2026-12-06']);
  const many = Array.from({ length: 9 }, (_, i) => day(`2026-11-${String(20 + i).padStart(2, '0')}`));
  const out = rollPast(many, day('2026-12-06', 70), '2026-12-07')!;
  assert.equal(out.length, PAST_DAYS);
  assert.equal(out[0].date, '2026-12-06');
  assert.deepEqual(rollPast([day('2026-12-06', 50)], day('2026-12-06', 70), '2026-12-07')!.map((x) => x.hr[0].bpm), [70]);
  // dia sem nada medido não entra
  assert.deepEqual(rollPast([], { date: '2026-12-06', hr: [], stepsByHour: new Array(24).fill(0) }, '2026-12-07'), []);
});

test('commitSync guarda o dia anterior quando a leitura já é de outro dia', () => {
  const prev: Saved = { ...EMPTY_SAVED, today: { date: '2026-12-06', hr: [{ t: 1, bpm: 61 }], stepsByHour: new Array(24).fill(0) } };
  const p = commitSync(prev, result([]), { endMs: END, want: 30 });
  assert.deepEqual(p.pastDays?.map((x) => x.date), ['2026-12-06']);
  assert.equal(p.today?.date, '2026-12-07');
});
