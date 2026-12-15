/**
 * Estado guardado no aparelho. Regras que evitam perder dados:
 * - nada é gravado antes de a leitura do aparelho terminar (mudanças feitas antes são reaplicadas por cima do que estava guardado);
 * - se a leitura do aparelho falhar, nada é gravado nesta sessão;
 * - uma sincronização que termina depois de um `disconnect` é descartada.
 */
import { commitSync, DATA_VERSION, GROUP_HC_TYPE, hasUsableData, HISTORY_DAYS, RECENT_DAYS } from './merge';
import type { FetchResult } from './merge';
import type { Goals, HomeLayout, Saved, Status } from './types';
import { addDays, startOfDay } from './time';
import { moveDay24, untouchedV5, untouchedV6, untouchedV7, restoreWidgets, withDay24 } from './dashboard';

export const DEFAULT_GOALS: Goals = { steps: 8000, moveKcal: 500, exerciseMin: 30, sleepMin: 480, floors: 10, distanceM: 5000 };
/**
 * Versão do painel padrão. v5 = estresse ao lado do sono, FC em 3º, sem peso, gordura e FC em repouso (Rod, 2026-12-10);
 * v6 = 24 horas pequeno antes de Metas (Rod, 14/12); v7 = o 24 horas passa para antes de Esta semana (Rod, 14/12).
 */
export const DASH_V = 8;
export const EMPTY_LAYOUT: HomeLayout = { order: [], hidden: [], tileOrder: [], tileHidden: [], dashV: DASH_V };
export const EMPTY_SAVED: Saved = { connected: false, writeWorkouts: true, sample: false, days: [], today: null, syncedAt: null, goals: DEFAULT_GOALS, layout: EMPTY_LAYOUT };

export type KV = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<unknown> };
export type HealthPlatform = {
  status(): Promise<Status>;
  /** Só Android: permissões de leitura concedidas (`null` = não deu para saber). */
  access?(): Promise<{ granted: ReadonlySet<string> | null }>;
  fetch(startMs: number, endMs: number, granted: ReadonlySet<string> | null): Promise<FetchResult>;
};
export type Patch = Partial<Saved> | ((s: Saved) => Partial<Saved>);
export type HealthStore = {
  get(): Saved; subscribe(f: () => void): () => void; ready(): Promise<void>; flush(): Promise<void>;
  update(p: Patch): void; sync(days?: number): Promise<void>; disconnect(): void;
};

export function normalizeSaved(raw: unknown): Saved {
  const j: any = raw && typeof raw === 'object' ? raw : {};
  const s: Saved = { ...EMPTY_SAVED, ...j, days: Array.isArray(j.days) ? j.days : [], goals: { ...DEFAULT_GOALS, ...(j.goals ?? {}) }, layout: { ...EMPTY_LAYOUT, ...(j.layout ?? {}) } };
  // Painel salvo antes da v5 volta UMA vez ao padrão novo. Decidido aqui, com o que veio do disco: na tela, rodava antes
  // de o store carregar e apagava o painel arrumado a cada abertura do app (bug do Rod, 14/12).
  if (j.layout?.dashV === DASH_V) return s;
  // v5 -> v7 e v6 -> v7: só quem não arrumou o painel ganha (v5) ou tem movido (v6) o 24 horas, que fica antes de Esta
  // semana; quem arrumou fica como montou. Feito UMA vez: depois o layout é v7 e, se a pessoa tirar o widget, ele não volta.
  // v8 (Rod, 15/12): widgets sempre visíveis; o painel que o app salvou sem os widgets sem dado volta a ter os 8.
  if (j.layout?.dashV === 5) return { ...s, dash: s.dash && untouchedV5(s.dash) ? restoreWidgets(withDay24(s.dash)) : s.dash, layout: { ...s.layout, dashV: DASH_V } };
  if (j.layout?.dashV === 6) return { ...s, dash: s.dash && untouchedV6(s.dash) ? restoreWidgets(moveDay24(s.dash)) : s.dash, layout: { ...s.layout, dashV: DASH_V } };
  if (j.layout?.dashV === 7) return { ...s, dash: s.dash && untouchedV7(s.dash) ? restoreWidgets(s.dash) : s.dash, layout: { ...s.layout, dashV: DASH_V } };
  const { dash: _old, ...rest } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...rest, layout: EMPTY_LAYOUT };
}

export function createHealthStore(d: { storage: KV; key: () => string; platform: HealthPlatform; now?: () => number }): HealthStore {
  const now = d.now ?? Date.now;
  let state: Saved = EMPTY_SAVED;
  let loading: Promise<void> | null = null;
  let loaded = false;
  let canWrite = true;
  let queued: Patch[] = [];
  let writes: Promise<unknown> = Promise.resolve();
  let syncing: Promise<void> | null = null;
  let epoch = 0; // muda a cada disconnect
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  const apply = (p: Patch) => { state = { ...state, ...(typeof p === 'function' ? p(state) : p) }; };
  // uma gravação de cada vez, sempre com o estado mais novo
  const persist = () => { if (canWrite) writes = writes.then(() => d.storage.setItem(d.key(), JSON.stringify(state))).catch(() => {}); };

  const ready = () => {
    loading ??= (async () => {
      let raw: string | null = null;
      try { raw = await d.storage.getItem(d.key()); } catch { canWrite = false; }
      if (raw) {
        try { state = normalizeSaved(JSON.parse(raw)); } catch { state = EMPTY_SAVED; }
        for (const p of queued) apply(p);
      }
      loaded = true;
      if (queued.length) persist();
      queued = [];
      emit();
    })();
    return loading;
  };

  const update = (p: Patch) => {
    apply(p); // a tela reage na hora
    if (loaded) persist();
    else { queued.push(p); ready(); }
    emit();
  };

  const runSync = async (days: number | undefined, mine: number) => {
    if ((await d.platform.status()) !== 'ready') return;
    const access = (await d.platform.access?.()) ?? { granted: null };
    const end = now();
    const regained = !!access.granted && (state.denied ?? []).some((g) => access.granted!.has(GROUP_HC_TYPE[g]));
    const full = !state.backfilledAt || state.dataVersion !== DATA_VERSION || regained;
    let want = days ?? (full ? HISTORY_DAYS : RECENT_DAYS);
    const read = (n: number) => d.platform.fetch(startOfDay(addDays(end, -n)), end, access.granted);
    let r = await read(want);
    // período longo recusado: tenta só os últimos 30
    if (!hasUsableData(r) && want > RECENT_DAYS) { want = RECENT_DAYS; r = await read(want); }
    if (mine !== epoch || !state.connected) return;
    update((s) => commitSync(s, r, { endMs: end, want }));
  };

  return {
    get: () => state,
    subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; },
    ready,
    flush: async () => { await writes; },
    update,
    async sync(days) {
      await ready();
      if (!state.connected) return;
      if (!syncing) {
        const run: Promise<void> = runSync(days, epoch).catch(() => {}).finally(() => { if (syncing === run) syncing = null; });
        syncing = run;
      }
      return syncing;
    },
    disconnect() {
      epoch++;
      syncing = null;
      update({ connected: false, days: [], today: null, syncedAt: null, backfilledAt: null, attemptAt: null, dataVersion: undefined, denied: undefined, fullTries: undefined, sources: undefined });
    },
  };
}
