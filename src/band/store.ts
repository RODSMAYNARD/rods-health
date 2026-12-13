/**
 * Lado do app da pulseira, igual no Reps e no ProteinWay: onde a pulseira pareada e as medições ficam no aparelho,
 * a conexão única (tela, "Medir agora" e tarefa em segundo plano dividem o mesmo driver) e as medições na hora.
 * Sem tela, tema nem tradução: o Reps importa isto na tarefa em segundo plano (o Android acorda só o JavaScript).
 * A tela de parear fica em `./screen`; o app só diz onde guardar (`configureBand`).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMPTY_BAND, mergeBandSeries, toBandSeries, type BandSeries } from '../core/band';
import {
  addReading, createBandDriver, ensureBlePermissions, measureInBackground, mergeStressDay, STRESS_CONFIRMED,
  type BloodPressureReading, type DaySteps, type HealthBandDriver, type HeartRateSample, type StressDay,
} from './device';

/** Chaves do AsyncStorage da pulseira. */
export type BandKeys = {
  paired: string; sync: string;
  /** formato antigo (só a última medição) */
  oldBp: string;
  history: string;
  /** '0' = a pessoa desligou a medição com o app fechado */
  background: string; backgroundRun: string;
  /** estresse por dia (48 leituras de 30 min) */
  stress: string;
  /** FC e oxigenação do "Medir tudo" (opcional: sem a chave, fica em `<history>:vitals`) */
  vitals?: string;
  /** Histórico da pulseira: FC de 5 em 5 min e passos de 15 em 15 min (opcional: sem a chave, fica em `<history>:series`) */
  series?: string;
};
const NAMES: Record<keyof BandKeys, string> = { paired: 'paired', sync: 'last', oldBp: 'bp', history: 'bp-history', background: 'background', backgroundRun: 'background-run', stress: 'stress', vitals: 'vitals', series: 'series' };
/** Chaves com prefixo fixo, para app sem várias contas no aparelho: 'proteinway:band' → 'proteinway:band:paired'… */
export const bandKeysWithPrefix = (prefix: string): BandKeys =>
  Object.fromEntries(Object.entries(NAMES).map(([k, n]) => [k, `${prefix}:${n}`])) as BandKeys;

/** Medição com o app fechado: só no app que agenda a tarefa (Reps, Android). Sem isso a tela não mostra a chave. */
export type BandBackground = {
  available: boolean;
  enabled: () => Promise<boolean>;
  /** Devolve false se o sistema recusou. */
  setEnabled: (on: boolean) => Promise<boolean>;
  /** Agenda ou cancela conforme há pulseira pareada e a chave está ligada. */
  sync: () => Promise<boolean>;
};
export type BandConfig = {
  /** Chaves de quem está usando o aparelho agora; null = ninguém (nada para ler nem gravar). */
  keys: () => Promise<BandKeys | null>;
  background?: BandBackground;
};
let C: BandConfig | null = null;
/** Liga a pulseira ao app. Chamar uma vez, antes da tela da pulseira ou do "Medir agora". */
export function configureBand(c: BandConfig) { C = c; }
export const myBandKeys = async (): Promise<BandKeys | null> => (C ? C.keys() : null);
export const bandBackground = (): BandBackground | null => C?.background ?? null;

export interface BackgroundRun { at: number; outcome: 'measured' | 'no-reading' | 'failed' }

let driver: HealthBandDriver | null = null;
/** Um só driver para a tela e a tarefa (o gerenciador Bluetooth é único no processo). */
export function getBandDriver(): HealthBandDriver | null {
  driver ??= createBandDriver();
  return driver;
}

// Com a tela Pulseira aberta a conexão é dela: o resto não conecta por conta própria nem a derruba.
let screenOpen = false;
export const setBandScreenOpen = (open: boolean) => { screenOpen = open; };

export async function readHistory(): Promise<BloodPressureReading[]> {
  const k = await myBandKeys();
  if (!k) return [];
  const [h, old] = await Promise.all([AsyncStorage.getItem(k.history), AsyncStorage.getItem(k.oldBp)]);
  return h ? JSON.parse(h) : old ? [JSON.parse(old)] : [];
}

/** Relê antes de gravar: a tela e a tarefa escrevem no mesmo histórico. */
export async function appendReading(reading: BloodPressureReading): Promise<BloodPressureReading[]> {
  const next = addReading(await readHistory(), reading);
  const k = await myBandKeys();
  if (k) await AsyncStorage.setItem(k.history, JSON.stringify(next));
  return next;
}

/** Uma medição do "Medir tudo": FC e oxigenação vão para os gráficos da Saúde (a pressão fica no histórico acima). */
export interface VitalsReading { at: number; heartRate: number | null; spo2: number | null }
export const vitalsKey = (k: BandKeys) => k.vitals ?? `${k.history}:vitals`;

export async function readVitals(): Promise<VitalsReading[]> {
  const k = await myBandKeys();
  const raw = k ? await AsyncStorage.getItem(vitalsKey(k)) : null;
  return raw ? JSON.parse(raw) : [];
}

/** Relê antes de gravar; mais nova primeiro, até 500 (cerca de um ano medindo um pouco por dia). */
export async function appendVitals(v: VitalsReading): Promise<VitalsReading[]> {
  if (v.heartRate == null && v.spo2 == null) return readVitals();
  const next = [v, ...(await readVitals()).filter((x) => x.at !== v.at)].sort((a, b) => b.at - a.at).slice(0, 500);
  const k = await myBandKeys();
  if (k) await AsyncStorage.setItem(vitalsKey(k), JSON.stringify(next));
  return next;
}

export const seriesKey = (k: BandKeys) => k.series ?? `${k.history}:series`;

/** FC e passos guardados da pulseira (últimos 14 dias). */
export async function readBandSeries(): Promise<BandSeries> {
  const k = await myBandKeys();
  const raw = k ? await AsyncStorage.getItem(seriesKey(k)) : null;
  return raw ? JSON.parse(raw) : EMPTY_BAND;
}

/** Meia-noite local de hoje e dos `n - 1` dias antes, em segundos (pedido do histórico de FC, um dia por vez). */
const lastDayStarts = (n: number, now = Date.now()) =>
  Array.from({ length: n }, (_, i) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i); return Math.floor(d.getTime() / 1000); });

/** Lê passos e FC dos últimos `days` dias na pulseira já conectada e guarda (junta ao que já havia). */
export async function pullBandSeries(d: HealthBandDriver, k: BandKeys, days = 3): Promise<{ series: BandSeries; steps: DaySteps[] }> {
  const steps = await d.syncSteps(days);
  const hr: HeartRateSample[] = [];
  for (const day of lastDayStarts(days)) hr.push(...(await d.heartHistory(day).catch(() => [] as HeartRateSample[])));
  const next = mergeBandSeries(await readBandSeries(), toBandSeries(steps, hr));
  // saiu da conta durante a leitura: não gravar de volta
  if ((await myBandKeys())?.history === k.history) await AsyncStorage.setItem(seriesKey(k), JSON.stringify(next));
  return { series: next, steps };
}

let seriesRun: Promise<BandSeries | null> | null = null;
/** Lê FC e passos da pulseira pareada e guarda. Sem pulseira: devolve o guardado. null = não deu (Bluetooth, fora de alcance). */
export function syncBandSeries(): Promise<BandSeries | null> {
  seriesRun ??= (async () => {
    const k = await myBandKeys();
    const paired = k && (await AsyncStorage.getItem(k.paired));
    const d = paired ? getBandDriver() : null;
    if (!paired || !d) return readBandSeries();
    const ours = !d.connected; // conexão já aberta pela tela Pulseira: usa e não derruba
    if (ours && screenOpen) return null;
    try {
      if (ours) {
        if (!(await ensureBlePermissions())) return null;
        await d.connect((JSON.parse(paired) as { id: string }).id);
      }
      return (await pullBandSeries(d, k)).series;
    } catch {
      return null;
    } finally {
      if (ours && !screenOpen) await d.disconnect().catch(() => {});
    }
  })().finally(() => { seriesRun = null; });
  return seriesRun;
}

export async function readStress(): Promise<StressDay[]> {
  const k = await myBandKeys();
  const raw = k ? await AsyncStorage.getItem(k.stress) : null;
  return raw ? JSON.parse(raw) : [];
}

let stressRun: Promise<StressDay[] | null> | null = null;
/** Lê o estresse de hoje na pulseira pareada e guarda. null = não deu (sem pulseira, sem Bluetooth, fora de alcance). */
export function syncStress(): Promise<StressDay[] | null> {
  if (!STRESS_CONFIRMED) return readStress(); // pedido ainda não confirmado: nem conectar
  stressRun ??= (async () => {
    const k = await myBandKeys();
    const paired = k && (await AsyncStorage.getItem(k.paired));
    const d = paired ? getBandDriver() : null;
    if (!paired || !d) return readStress(); // sem pulseira não é falha
    // conexão já aberta pela tela Pulseira: usa e não derruba
    const ours = !d.connected;
    if (ours && screenOpen) return null;
    try {
      if (ours) {
        if (!(await ensureBlePermissions())) return null;
        await d.connect((JSON.parse(paired) as { id: string }).id);
      }
      const readAt = Date.now(); // antes do pedido: a resposta pode chegar depois da meia-noite
      const values = await d.stressToday();
      const next = mergeStressDay(await readStress(), readAt, values);
      // saiu da conta durante a leitura: não gravar de volta
      if ((await myBandKeys())?.stress !== k.stress) return null;
      await AsyncStorage.setItem(k.stress, JSON.stringify(next));
      return next;
    } catch {
      return null;
    } finally {
      if (ours && !screenOpen) await d.disconnect().catch(() => {});
    }
  })().finally(() => { stressRun = null; });
  return stressRun;
}

export type MeasureError = 'no-band' | 'bluetooth' | 'busy' | 'no-reading' | 'failed';
export type MeasureNowResult = { reading?: BloodPressureReading; error?: MeasureError };
let measureRun: Promise<unknown> | null = null;

/**
 * Uma medição por vez na pulseira pareada (botão "Medir agora" da Saúde, Rod 2026-12-12).
 * Mesma regra do estresse: usa a conexão da tela Pulseira se estiver aberta (sem derrubar); senão conecta e desconecta.
 */
export function withBand<T>(fn: (d: HealthBandDriver, k: BandKeys) => Promise<T & { error?: MeasureError }>): Promise<T & { error?: MeasureError }> {
  if (measureRun) return Promise.resolve({ error: 'busy' } as T & { error?: MeasureError });
  const p = (async () => {
    const k = await myBandKeys();
    const paired = k && (await AsyncStorage.getItem(k.paired));
    const d = paired ? getBandDriver() : null;
    if (!k || !paired || !d) return { error: 'no-band' } as T & { error?: MeasureError };
    const ours = !d.connected;
    if (ours && screenOpen) return { error: 'busy' } as T & { error?: MeasureError };
    try {
      if (ours) {
        if (!(await ensureBlePermissions())) return { error: 'bluetooth' } as T & { error?: MeasureError };
        await d.connect((JSON.parse(paired) as { id: string }).id);
      }
      return await fn(d, k);
    } catch {
      return { error: 'failed' } as T & { error?: MeasureError };
    } finally {
      if (ours && !screenOpen) await d.disconnect().catch(() => {});
    }
  })().finally(() => { measureRun = null; });
  measureRun = p;
  return p;
}

/** Pressão agora (~25 s); guarda no histórico da pulseira. */
export function measureNow(): Promise<MeasureNowResult> {
  return withBand<MeasureNowResult>(async (d, k) => {
    const r = await d.measureBloodPressure();
    if (!r) return { error: 'no-reading' };
    const reading: BloodPressureReading = { ...r, at: Date.now() };
    // saiu da conta durante a medição: não gravar no histórico de outra
    if ((await myBandKeys())?.history === k.history) await appendReading(reading);
    return { reading };
  });
}

/** Frequência cardíaca agora (~15 s). */
export function measureHrNow(): Promise<{ bpm?: number; at?: number; error?: MeasureError }> {
  return withBand<{ bpm?: number; at?: number }>(async (d) => {
    const bpm = await d.measureHeartRate();
    if (!bpm) return { error: 'no-reading' };
    const at = Date.now();
    await appendVitals({ at, heartRate: bpm, spo2: null }); // entra no gráfico do dia da FC
    return { bpm, at };
  });
}

/** Pulseira pareada para a linha de estado do "Medir agora" (não conecta só para isso; bateria só com conexão aberta). */
export async function bandInfo(): Promise<{ name: string; connected: boolean; battery?: number } | null> {
  const k = await myBandKeys();
  const paired = k && (await AsyncStorage.getItem(k.paired));
  if (!paired) return null;
  let name = 'H59';
  try { name = (JSON.parse(paired) as { name?: string }).name || name; } catch { /* nome padrão */ }
  const d = getBandDriver();
  const connected = !!d?.connected;
  let battery: number | undefined;
  if (connected && !measureRun) { try { battery = (await d!.battery()).level; } catch { /* sem bateria */ } }
  return { name, connected, battery };
}

/** Um despertar da tarefa em segundo plano (o app agenda com expo-background-task e chama isto). */
export async function runBandTask(): Promise<void> {
  const k = await myBandKeys();
  const paired = k && (await AsyncStorage.getItem(k.paired));
  const d = paired ? getBandDriver() : null;
  if (!paired || !d || screenOpen) return; // a tela mede sozinha
  await syncStress(); // a pulseira só guarda o dia corrente: aproveitar cada despertar
  await syncBandSeries(); // FC e passos (a pulseira guarda poucos dias)
  const result = await measureInBackground(d, (JSON.parse(paired) as { id: string }).id, await readHistory());
  if (result.outcome === 'recent') return;
  // a conta mudou durante a medição: não gravar no histórico de outra
  if ((await myBandKeys())?.history !== k.history) return;
  if (result.outcome === 'measured') await appendReading(result.reading);
  const run: BackgroundRun = { at: Date.now(), outcome: result.outcome };
  await AsyncStorage.setItem(k.backgroundRun, JSON.stringify(run));
}

/** Liga a pulseira à Saúde: o que o `configureHealth` precisa para o "Medir agora" e o widget da Pressão. */
export const bandHealthBridge = () => ({
  measureBloodPressure: measureNow,
  measureHeartRate: measureHrNow,
  bandInfo,
  readBloodPressure: readHistory,
  readBandVitals: readVitals,
  readBandSeries,
  syncBandSeries,
});
