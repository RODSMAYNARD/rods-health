/**
 * Camada única de saúde/wearables.
 *
 * O app NÃO fala com cada relógio/pulseira: lê do "cofre" de saúde do aparelho, que recebe os dados de todos eles.
 * - iOS: Apple Saúde (HealthKit) → Apple Watch, Garmin, Oura, Whoop, Polar, Withings, Samsung (via app), etc.
 * - Android: Health Connect → Fitbit / Pixel Watch, Samsung Galaxy Watch, Garmin, Oura, Whoop, Polar, Xiaomi/Amazfit (Zepp), etc.
 * - Fitbit no iPhone NÃO grava no Apple Saúde: para esse caso será preciso a Google Health API (OAuth + servidor), ver `CLOUD_PROVIDERS`.
 *
 * Os cálculos (noites, junção com o que já estava guardado, batimentos, estado) ficam em `core/`, sem nada nativo, com testes (`npm test`).
 * Os módulos nativos são carregados com try/require: sem eles (build antigo, Expo Go, web) tudo devolve "indisponível", sem erro.
 * Os dados ficam SÓ NO APARELHO (AsyncStorage (chave definida em `configureHealth`; no Reps é `reps:health:v1`)), nunca vão para o Supabase.
 * "Dados de exemplo" (`sample`) gera 30 dias fictícios só para ver as telas; nunca são gravados nem misturados com os reais.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { downsample, eachHcHrSample, eachPoint, summarizeWorkoutHr } from './core/hr';
import { coverFrom, GROUP_HC_TYPE, readAllPages, RECENT_DAYS, runRead, STAGE_NIGHTS, HISTORY_DAYS, visibleDays } from './core/merge';
import type { FetchResult, GroupRead } from './core/merge';
import { logWater } from './core/water';
import { bucketHours, summarizeHrv, summarizeResp, summarizeSpo2, type HourlyKind, type Point, type Series } from './core/night';
import { applySleep, hcSleepSamples, hkSleepSamples, SLEEP_PAD_MS, sleepDays } from './core/sleep';
import { bandInfo, canSyncBand, readBandSeries, readBandVitals, syncBandSeries, syncStress } from './host';
import { bandDue, bandHourlySteps, bandHr, EMPTY_BAND, hasBandData, hasDevice, maxHourly, sampleOffByBand, sampleShown, withBandDays, withBandToday, type BandSeries } from './core/band';
import { createHealthStore, DEFAULT_GOALS, EMPTY_LAYOUT } from './core/store';
import { hrvByNight, readinessInfo, vsBase } from './core/indicators';
import { addDays, avg, dayBounds, dayKey, pct, r0, r1, startOfDay, todayKey, valuesByDay } from './core/time';
import type { DashItem, DayHealth, Goals, Group, HealthSource, HomeLayout, HrPoint, Intraday, Saved, SleepSeg, SleepStageName, Status, WorkoutHr } from './core/types';

/* eslint-disable @typescript-eslint/no-require-imports */
let HK: typeof import('@kingstinct/react-native-healthkit') | null = null;
let HC: typeof import('react-native-health-connect') | null = null;
if (Platform.OS === 'ios') { try { HK = require('@kingstinct/react-native-healthkit'); } catch { HK = null; } }
if (Platform.OS === 'android') { try { HC = require('react-native-health-connect'); } catch { HC = null; } }
/* eslint-enable @typescript-eslint/no-require-imports */

export type Provider = 'apple' | 'healthconnect';
export const PROVIDER: Provider | null = Platform.OS === 'ios' ? 'apple' : Platform.OS === 'android' ? 'healthconnect' : null;
export const PROVIDER_NAME = PROVIDER === 'apple' ? 'Apple Health' : 'Health Connect';

/** Aparelhos que chegam pelo cofre de cada sistema (texto da tela de conexões). */
export const DEVICES: Record<Provider, string[]> = {
  apple: ['Apple Watch', 'Garmin', 'Oura', 'Whoop', 'Polar', 'Withings', 'Samsung Galaxy Watch', 'Amazfit / Zepp'],
  healthconnect: ['Fitbit', 'Pixel Watch', 'Samsung Galaxy Watch', 'Garmin', 'Oura', 'Whoop', 'Polar', 'Withings', 'Amazfit / Zepp', 'Xiaomi'],
};

/** Conexões na nuvem (precisam de servidor + OAuth): só interface por enquanto. */
export const CLOUD_PROVIDERS = [
  { id: 'google-health', name: 'Fitbit (Google Health)', note: 'For Fitbit on iPhone. Needs the Google Health API (the old Fitbit Web API was shut down in 2026).' },
  { id: 'garmin', name: 'Garmin Connect', note: 'Direct Garmin sync, including Garmin on iPhone without Apple Health.' },
] as const;

export type { DashItem, DayHealth, Goals, HealthSource, HomeLayout, HrPoint, Intraday, SleepSeg, SleepStageName, Status, WorkoutHr };
export { DEFAULT_GOALS, HISTORY_DAYS, dayKey, todayKey };

let KEY = 'rods-health:v1';
export function setStorageKey(k: string) { KEY = k; }

/**
 * Se o app grava treinos no Apple Saúde / Health Connect (`saveWorkout`). Sem isso o módulo não pede a permissão de
 * gravar treino nem mostra a opção: as lojas não aceitam permissão pedida sem uso (Play: "you must not request access
 * to these data types"). Padrão: grava (Reps). O ProteinWay desliga em `configureHealth({ writesWorkouts: false })`.
 */
let WRITES_WORKOUTS = true;
export function setWritesWorkouts(v: boolean) { WRITES_WORKOUTS = v; }
export const writesWorkouts = () => WRITES_WORKOUTS;
/** O app declarou a permissão de pressão arterial (READ_BLOOD_PRESSURE no app.json / HealthKit)? Só então o módulo pede e lê. */
let READS_BP = false;
export function setReadsBloodPressure(v: boolean) { READS_BP = v; }
export const readsBloodPressure = () => READS_BP;

// ---------- Health Connect (Android) ----------
const HC_READ = [
  'SleepSession', 'HeartRate', 'RestingHeartRate', 'HeartRateVariabilityRmssd', 'Steps', 'ExerciseSession',
  'ActiveCaloriesBurned', 'TotalCaloriesBurned', 'Distance', 'FloorsClimbed', 'OxygenSaturation', 'RespiratoryRate', 'Vo2Max', 'Weight', 'BodyFat',
] as const;
type HcType = (typeof HC_READ)[number];

async function hcStatus(): Promise<Status> {
  if (!HC) return 'needs-build';
  try {
    const s = await HC.getSdkStatus();
    // SDK_UNAVAILABLE = o aparelho não aceita Health Connect (abaixo do Android 9): não há o que instalar.
    // Não instalado (Android 9 a 13) ou desatualizado chega como PROVIDER_UPDATE_REQUIRED (referência do HealthConnectClient).
    if (s === HC.SdkAvailabilityStatus.SDK_UNAVAILABLE) return 'unsupported';
    if (s === HC.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needs-update';
    return (await HC.initialize()) ? 'ready' : 'not-installed';
  } catch { return 'needs-build'; }
}

async function hcConnect(): Promise<boolean> {
  if (!HC || (await hcStatus()) !== 'ready') return false;
  const perms = [...[...HC_READ, ...(READS_BP ? ['BloodPressure' as const] : [])].map((recordType) => ({ accessType: 'read' as const, recordType })), ...(WRITES_WORKOUTS ? [{ accessType: 'write' as const, recordType: 'ExerciseSession' as const }] : [])];
  // Sem "ReadHealthDataHistory" o Health Connect só entrega 30 dias antes da 1ª permissão; negar não impede o resto.
  const granted = await HC.requestPermission([...perms, { accessType: 'read', recordType: 'ReadHealthDataHistory' }] as any);
  return granted.some((p: any) => p.accessType === 'read' && p.recordType !== 'ReadHealthDataHistory');
}

const hcRead = (type: HcType, start: Date, end: Date) =>
  readAllPages<any>((pageToken) => HC!.readRecords(type as any, { timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() }, pageToken }) as Promise<any>);

/** Permissões de leitura que valem agora (a de histórico a biblioteca não informa). */
async function hcAccess(): Promise<{ granted: ReadonlySet<string> | null }> {
  try {
    const list: any[] = await HC!.getGrantedPermissions();
    return { granted: new Set<string>(list.filter((p) => p.accessType === 'read').map((p) => p.recordType)) };
  } catch { return { granted: null }; }
}

/**
 * Pressão arterial gravada no Health Connect por qualquer app (pulseira, medidor de braço). Rod, 2026-12-12: a pulseira mede
 * e o app não mostrava, porque o módulo nem pedia esse dado. Só lê com a permissão declarada pelo app (`readsBloodPressure`).
 */
export async function readHcBloodPressure(days = 365): Promise<{ systolic: number; diastolic: number; at: number; source?: string }[]> {
  if (PROVIDER !== 'healthconnect' || !HC || !READS_BP) return [];
  try {
    const { granted } = await hcAccess();
    if (granted && !granted.has('BloodPressure')) return [];
    const rows = await readAllPages<any>((pageToken) => HC!.readRecords('BloodPressure' as any, { timeRangeFilter: { operator: 'between', startTime: new Date(Date.now() - days * 86400000).toISOString(), endTime: new Date().toISOString() }, pageToken }) as Promise<any>);
    return rows.map((r) => ({
      systolic: Math.round(r.systolic?.inMillimetersOfMercury ?? NaN), diastolic: Math.round(r.diastolic?.inMillimetersOfMercury ?? NaN),
      at: new Date(r.time).getTime(), source: r.metadata?.dataOrigin ? sourceName(r.metadata.dataOrigin) : undefined,
    })).filter((x) => x.systolic > 0 && x.diastolic > 0 && isFinite(x.at));
  } catch { return []; }
}

/** Pressão arterial do Apple Saúde (sistólica e diastólica são amostras separadas com o mesmo horário). Só com `readsBloodPressure`. */
export async function readHkBloodPressure(days = 365): Promise<{ systolic: number; diastolic: number; at: number; source?: string }[]> {
  if (PROVIDER !== 'apple' || !HK || !READS_BP) return [];
  try {
    const filter = { date: { startDate: new Date(Date.now() - days * 86400000), endDate: new Date() } };
    const q = (id: string) => HK!.queryQuantitySamples(id as any, { limit: 0, ascending: true, unit: 'mmHg', filter } as any) as Promise<any[]>;
    const [sys, dia] = await Promise.all([q('HKQuantityTypeIdentifierBloodPressureSystolic'), q('HKQuantityTypeIdentifierBloodPressureDiastolic')]);
    const byTime = new Map<number, any>();
    dia.forEach((d) => byTime.set(new Date(d.startDate).getTime(), d));
    return sys.map((x) => {
      const at = new Date(x.startDate).getTime(); const d = byTime.get(at);
      return d ? { systolic: Math.round(x.quantity), diastolic: Math.round(d.quantity), at, source: x.sourceRevision?.source?.name } : null;
    }).filter((x): x is { systolic: number; diastolic: number; at: number; source: any } => !!x && x.systolic > 0 && x.diastolic > 0);
  } catch { return []; }
}

/** Totais por dia pelo próprio Health Connect (ele tira duplicados entre relógio e celular). */
async function hcDaily(type: 'HeartRate' | 'Steps' | 'ActiveCaloriesBurned' | 'TotalCaloriesBurned' | 'Distance' | 'FloorsClimbed' | 'ExerciseSession', start: Date, end: Date) {
  const rows: any[] = await HC!.aggregateGroupByPeriod({ recordType: type, timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() }, timeRangeSlicer: { period: 'DAYS', length: 1 } } as any);
  return rows.map((r) => ({ date: dayKey(new Date(r.startTime)), res: r.result as any, origins: (r.dataOrigins ?? []) as string[], endMs: new Date(r.endTime ?? r.startTime).getTime() }));
}

/** Nomes amigáveis dos apps que escrevem no Health Connect; o resto vira o último pedaço do nome do pacote. */
const SOURCE_NAMES: Record<string, string> = {
  'com.qcwireless.qcwatch': 'QWatch PRO', 'nodomain.freeyourgadget.gadgetbridge': 'Gadgetbridge',
  'com.google.android.apps.fitness': 'Google Fit', 'com.google.android.apps.healthdata': 'Health Connect',
  'com.sec.android.app.shealth': 'Samsung Health', 'com.fitbit.FitbitMobile': 'Fitbit', 'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.ouraring.oura': 'Oura', 'com.whoop.android': 'Whoop', 'com.xiaomi.wearable': 'Zepp Life / Mi Fitness',
  'com.huami.watch.hmwatchmanager': 'Zepp', 'com.withings.wiscale2': 'Withings', 'com.polar.polarflow': 'Polar Flow',
};
export function sourceName(pkg: string) {
  if (SOURCE_NAMES[pkg]) return SOURCE_NAMES[pkg];
  const last = pkg.split('.').pop() ?? pkg;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

/** Junta, por app de origem, o que ele gravou e quando foi o último dado (lido do `metadata` dos registros do Health Connect). */
function collectSources(groups: { kind: string; rows: any[]; at?: (r: any) => any }[], totals: { kind: string; origins: string[]; at: number }[]): HealthSource[] {
  const map = new Map<string, HealthSource>();
  const add = (id: string | undefined, kind: string, ms: number, device?: string, exact = true) => {
    if (!id) return;
    const cur = map.get(id) ?? { id, name: sourceName(id), kinds: [], lastMs: 0 };
    if (!cur.kinds.includes(kind)) cur.kinds.push(kind);
    if (isFinite(ms)) cur.lastMs = Math.max(cur.lastMs, ms);
    // soma diária (passos, calorias...) só diz o dia, não a hora da leitura: não entra em `lastBy`
    if (isFinite(ms) && exact) { cur.lastBy = { ...cur.lastBy, [kind]: Math.max(cur.lastBy?.[kind] ?? 0, ms) }; }
    if (device && !cur.device) cur.device = device;
    map.set(id, cur);
  };
  for (const g of groups) {
    for (const r of g.rows) {
      const m = r.metadata ?? {};
      const dev = [m.device?.manufacturer, m.device?.model].filter((x: any) => x && !/^unknown$/i.test(String(x))).join(' ').trim() || undefined; // 'Unknown' = fabricante não informado
      add(m.dataOrigin, g.kind, new Date((g.at ? g.at(r) : r.endTime ?? r.time ?? r.startTime) ?? 0).getTime(), dev);
    }
  }
  for (const s of totals) s.origins.forEach((o) => add(o, s.kind, s.at, undefined, false));
  return [...map.values()].sort((a, b) => b.lastMs - a.lastMs);
}

const SOURCE_KINDS = ['Sleep', 'Heart rate', 'Resting heart rate', 'HRV', 'Oxygen saturation', 'Respiratory rate', 'Weight', 'Body fat'];
const mean0 = (v: number[]) => r0(avg(v));
const mean1 = (v: number[]) => r1(avg(v));
const last1 = (v: number[]) => r1(v[v.length - 1]);

async function hcFetch(startMs: number, endMs: number, granted: ReadonlySet<string> | null): Promise<FetchResult> {
  const start = new Date(startMs), end = new Date(endMs);
  const from = dayKey(start), to = dayKey(end);
  const safeFrom = dayKey(new Date(addDays(endMs, -(RECENT_DAYS - 1))));
  const stagesFrom = dayKey(new Date(addDays(endMs, -STAGE_NIGHTS)));
  const raw: Record<string, any[]> = {}; // registros crus, para saber quem gravou
  const totals: Record<string, Awaited<ReturnType<typeof hcDaily>>> = {};

  const read = async (group: Group, load: () => Promise<DayHealth[]>): Promise<GroupRead> => {
    const o = await runRead(granted, GROUP_HC_TYPE[group], load);
    return o.status === 'ok' ? { group, status: 'ok', from: coverFrom(from, safeFrom, o.value), to, days: o.value } : { group, status: o.status };
  };
  const records = (group: Group, type: HcType, kind: string, field: keyof DayHealth, val: (r: any) => number | undefined, reduce: (v: number[]) => number | undefined) =>
    read(group, async () => {
      const rows = await hcRead(type, start, end);
      raw[kind] = rows;
      return [...valuesByDay(rows, (r: any) => r.time ?? r.startTime, val)].map(([date, v]) => ({ date, [field]: reduce(v) }) as DayHealth);
    });
  const daily = (group: Group, type: Parameters<typeof hcDaily>[0], field: keyof DayHealth, val: (res: any) => number | undefined) =>
    read(group, async () => {
      const rows = (totals[type] = await hcDaily(type, start, end));
      const out: DayHealth[] = [];
      for (const x of rows) { const v = val(x.res); if (v) out.push({ date: x.date, [field]: r0(v) } as DayHealth); }
      return out;
    });

  const sleepP = read('sleep', async () => {
    const rows = await hcRead('SleepSession', new Date(startMs - SLEEP_PAD_MS), end);
    raw.Sleep = rows;
    return sleepDays(hcSleepSamples(rows), { firstDay: from, lastDay: to, stagesFrom });
  });
  const reads = await Promise.all([
    sleepP,
    records('restingHr', 'RestingHeartRate', 'Resting heart rate', 'restingHr', (r) => r.beatsPerMinute, mean0),
    // VFC do dia = leituras durante o sono da noite que terminou no dia (Frente 4); dia sem noite = leituras do dia
    read('hrv', async () => {
      const rows = await hcRead('HeartRateVariabilityRmssd', start, end);
      raw.HRV = rows;
      const pts = rows.map((r: any) => ({ t: new Date(r.time ?? r.startTime).getTime(), v: r.heartRateVariabilityMillis })).filter((p: { t: number; v: number }) => isFinite(p.t) && typeof p.v === 'number');
      const sl = await sleepP;
      return [...hrvByNight(pts, sl.status === 'ok' ? sl.days : [], (t) => dayKey(new Date(t)))].map(([date, hrv]) => ({ date, hrv }) as DayHealth);
    }),
    records('spo2', 'OxygenSaturation', 'Oxygen saturation', 'spo2', (r) => r.percentage, mean1),
    records('respRate', 'RespiratoryRate', 'Respiratory rate', 'respRate', (r) => r.rate, mean1),
    records('vo2max', 'Vo2Max', 'VO2', 'vo2max', (r) => r.vo2MillilitersPerMinuteKilogram, last1),
    records('weight', 'Weight', 'Weight', 'weightKg', (r) => r.weight?.inKilograms, last1),
    records('bodyFat', 'BodyFat', 'Body fat', 'bodyFatPct', (r) => r.percentage, last1),
    // média/mín/máx do dia calculadas pelo Health Connect (batimentos crus de meses não cabem na memória)
    read('hrDay', async () => {
      const rows = (totals.HeartRate = await hcDaily('HeartRate', start, end));
      return rows.filter((x) => x.res.BPM_AVG).map((x) => ({ date: x.date, avgHr: r0(x.res.BPM_AVG), minHr: r0(x.res.BPM_MIN), maxHr: r0(x.res.BPM_MAX) }));
    }),
    daily('steps', 'Steps', 'steps', (x) => x.COUNT_TOTAL),
    daily('activeKcal', 'ActiveCaloriesBurned', 'activeKcal', (x) => x.ACTIVE_CALORIES_TOTAL?.inKilocalories),
    daily('totalKcal', 'TotalCaloriesBurned', 'totalKcal', (x) => x.ENERGY_TOTAL?.inKilocalories),
    daily('distance', 'Distance', 'distanceM', (x) => x.DISTANCE?.inMeters),
    daily('floors', 'FloorsClimbed', 'floors', (x) => x.FLOORS_CLIMBED_TOTAL),
    daily('exercise', 'ExerciseSession', 'exerciseMin', (x) => (x.EXERCISE_DURATION_TOTAL?.inSeconds ?? 0) / 60),
  ]);

  // Hoje: batimentos e passos por hora
  const t0 = new Date(startOfDay(endMs));
  const hr = await runRead(granted, 'HeartRate', async () => {
    const rows = await hcRead('HeartRate', t0, end);
    raw['Heart rate'] = rows;
    return downsample(eachHcHrSample(rows), 5, t0.getTime());
  });
  const steps = await runRead(granted, 'Steps', async () => {
    const rows: any[] = await HC!.aggregateGroupByDuration({ recordType: 'Steps', timeRangeFilter: { operator: 'between', startTime: t0.toISOString(), endTime: end.toISOString() }, timeRangeSlicer: { duration: 'HOURS', length: 1 } } as any);
    const byHour = new Array<number>(24).fill(0);
    rows.forEach((r) => { byHour[new Date(r.startTime).getHours()] = r.result?.COUNT_TOTAL ?? 0; });
    return byHour;
  });
  const recent = (type: string, kind: string) => (totals[type] ?? []).slice(-3).map((x) => ({ kind, origins: x.origins, at: x.endMs }));
  const sources = collectSources(
    SOURCE_KINDS.map((kind) => ({ kind, rows: raw[kind] ?? [] })),
    [...recent('Steps', 'Steps'), ...recent('HeartRate', 'Heart rate'), ...recent('Distance', 'Distance'), ...recent('ActiveCaloriesBurned', 'Active calories'),
      ...recent('TotalCaloriesBurned', 'Calories'), ...recent('FloorsClimbed', 'Floors'), ...recent('ExerciseSession', 'Active time')],
  );
  const sourcesComplete = ![...reads, hr, steps].some((x) => x.status === 'error');
  return { reads, today: { date: dayKey(t0), hr, steps }, sources, sourcesComplete };
}

// ---------- Apple Saúde (iOS) ----------
const HK_READ = [
  'HKCategoryTypeIdentifierSleepAnalysis', 'HKQuantityTypeIdentifierHeartRate', 'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN', 'HKQuantityTypeIdentifierStepCount', 'HKWorkoutTypeIdentifier',
  'HKQuantityTypeIdentifierActiveEnergyBurned', 'HKQuantityTypeIdentifierBasalEnergyBurned', 'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierFlightsClimbed', 'HKQuantityTypeIdentifierAppleExerciseTime', 'HKQuantityTypeIdentifierOxygenSaturation',
  'HKQuantityTypeIdentifierRespiratoryRate', 'HKQuantityTypeIdentifierVO2Max', 'HKQuantityTypeIdentifierBodyMass', 'HKQuantityTypeIdentifierBodyFatPercentage',
] as const;

async function hkStatus(): Promise<Status> {
  if (!HK) return 'needs-build';
  try { return HK.isHealthDataAvailable() ? 'ready' : 'unsupported'; } catch { return 'needs-build'; }
}

async function hkConnect(): Promise<boolean> {
  if (!HK || (await hkStatus()) !== 'ready') return false;
  // O iOS nunca diz se a LEITURA foi liberada (privacidade): true = a janela foi mostrada.
  const toRead = [...HK_READ, ...(READS_BP ? ['HKQuantityTypeIdentifierBloodPressureSystolic', 'HKQuantityTypeIdentifierBloodPressureDiastolic'] : [])];
  return HK.requestAuthorization({ toRead: toRead as any, toShare: (WRITES_WORKOUTS ? ['HKWorkoutTypeIdentifier'] : []) as any });
}

async function hkFetch(startMs: number, endMs: number): Promise<FetchResult> {
  const h = HK!;
  const start = new Date(startMs), end = new Date(endMs);
  const from = dayKey(start), to = dayKey(end);
  const stagesFrom = dayKey(new Date(addDays(endMs, -STAGE_NIGHTS)));
  const filter = { date: { startDate: start, endDate: end } };
  // O iPhone nunca diz se a leitura foi liberada: sem permissão vem vazio. Exceção (aparelho bloqueado) é erro.
  const read = async (group: Group, load: () => Promise<DayHealth[]>): Promise<GroupRead> => {
    const o = await runRead(null, null, load);
    return o.status === 'ok' ? { group, status: 'ok', from, to, days: o.value } : { group, status: o.status };
  };
  const stats = (id: any, opts: any[], unit: string, interval: any = { day: 1 }, since = start) =>
    h.queryStatisticsCollectionForQuantity(id, opts, since, interval, { filter: { date: { startDate: since, endDate: end } }, unit } as any) as Promise<any>;
  const samples = (group: Group, id: any, unit: string, field: keyof DayHealth, reduce: (v: number[]) => number | undefined, f = (x: number) => x) =>
    read(group, async () => {
      // Em ordem crescente: o padrão do HealthKit é a mais nova primeiro, e `last1` (peso, gordura, VO2) quer a última do dia.
      const rows: any[] = await (h.queryQuantitySamples(id, { limit: 0, ascending: true, filter, unit } as any) as Promise<any>);
      return [...valuesByDay(rows, (r) => r.startDate, (r) => f(r.quantity))].map(([date, v]) => ({ date, [field]: reduce(v) }) as DayHealth);
    });
  const sum = (group: Group, id: any, unit: string, field: keyof DayHealth) =>
    read(group, async () => {
      const rows: any[] = await stats(id, ['cumulativeSum'], unit);
      return rows.filter((r) => r.startDate && r.sumQuantity?.quantity).map((r) => ({ date: dayKey(new Date(r.startDate)), [field]: r0(r.sumQuantity.quantity) }) as DayHealth);
    });

  const sleepP = read('sleep', async () => {
    const rows: any = await h.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, filter: { date: { startDate: new Date(startMs - SLEEP_PAD_MS), endDate: end } } });
    return sleepDays(hkSleepSamples(rows), { firstDay: from, lastDay: to, stagesFrom });
  });
  const reads = await Promise.all([
    sleepP,
    samples('restingHr', 'HKQuantityTypeIdentifierRestingHeartRate', 'count/min', 'restingHr', mean0),
    // VFC do dia = leituras durante o sono (Frente 4); dia sem noite = leituras do dia
    read('hrv', async () => {
      const rows: any[] = await (h.queryQuantitySamples('HKQuantityTypeIdentifierHeartRateVariabilitySDNN', { limit: 0, ascending: true, filter, unit: 'ms' } as any) as Promise<any>);
      const pts = rows.map((r) => ({ t: new Date(r.startDate).getTime(), v: r.quantity })).filter((p) => isFinite(p.t) && typeof p.v === 'number');
      const sl = await sleepP;
      return [...hrvByNight(pts, sl.status === 'ok' ? sl.days : [], (t) => dayKey(new Date(t)))].map(([date, hrv]) => ({ date, hrv }) as DayHealth);
    }),
    samples('spo2', 'HKQuantityTypeIdentifierOxygenSaturation', '%', 'spo2', mean1, (x) => pct(x)!),
    samples('respRate', 'HKQuantityTypeIdentifierRespiratoryRate', 'count/min', 'respRate', mean1),
    samples('vo2max', 'HKQuantityTypeIdentifierVO2Max', 'ml/(kg*min)', 'vo2max', last1),
    samples('weight', 'HKQuantityTypeIdentifierBodyMass', 'kg', 'weightKg', last1),
    samples('bodyFat', 'HKQuantityTypeIdentifierBodyFatPercentage', '%', 'bodyFatPct', last1, (x) => pct(x)!),
    sum('steps', 'HKQuantityTypeIdentifierStepCount', 'count', 'steps'),
    sum('activeKcal', 'HKQuantityTypeIdentifierActiveEnergyBurned', 'kcal', 'activeKcal'),
    read('totalKcal', async () => {
      const [basal, active]: any[][] = await Promise.all([
        stats('HKQuantityTypeIdentifierBasalEnergyBurned', ['cumulativeSum'], 'kcal'), stats('HKQuantityTypeIdentifierActiveEnergyBurned', ['cumulativeSum'], 'kcal'),
      ]);
      const act = new Map<string, number>(active.filter((r) => r.startDate && r.sumQuantity).map((r) => [dayKey(new Date(r.startDate)), r0(r.sumQuantity.quantity)!]));
      return basal.filter((r) => r.startDate && r.sumQuantity?.quantity).map((r) => { const date = dayKey(new Date(r.startDate)); return { date, totalKcal: r0(r.sumQuantity.quantity + (act.get(date) ?? 0)) }; });
    }),
    sum('distance', 'HKQuantityTypeIdentifierDistanceWalkingRunning', 'm', 'distanceM'),
    sum('floors', 'HKQuantityTypeIdentifierFlightsClimbed', 'count', 'floors'),
    sum('exercise', 'HKQuantityTypeIdentifierAppleExerciseTime', 'min', 'exerciseMin'),
    read('hrDay', async () => {
      const rows: any[] = await stats('HKQuantityTypeIdentifierHeartRate', ['discreteAverage', 'discreteMin', 'discreteMax'], 'count/min');
      return rows.filter((r) => r.startDate && r.averageQuantity).map((r) => ({ date: dayKey(new Date(r.startDate)), avgHr: r0(r.averageQuantity.quantity), minHr: r0(r.minimumQuantity?.quantity), maxHr: r0(r.maximumQuantity?.quantity) }));
    }),
  ]);

  // Hoje: batimentos e passos por hora
  const t0 = new Date(startOfDay(endMs));
  const steps = await runRead(null, null, async () => {
    const byHour = new Array<number>(24).fill(0);
    ((await stats('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], 'count', { hour: 1 }, t0)) as any[]).forEach((r) => {
      if (r.startDate && r.sumQuantity) byHour[new Date(r.startDate).getHours()] = Math.round(r.sumQuantity.quantity);
    });
    return byHour;
  });
  const hr = await runRead(null, null, async () => {
    const rows: any[] = await (h.queryQuantitySamples('HKQuantityTypeIdentifierHeartRate', { limit: 0, ascending: true, unit: 'count/min', filter: { date: { startDate: t0, endDate: end } } }) as Promise<any>);
    return downsample(eachPoint(rows.map((r) => ({ t: new Date(r.startDate).getTime(), bpm: r.quantity }))));
  });
  return { reads, today: { date: dayKey(t0), hr, steps } };
}

// ---------- Dados de exemplo (só para ver as telas) ----------
function rand(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
export function sampleData(daysBack = HISTORY_DAYS): { days: DayHealth[]; today: Intraday } {
  const rnd = rand(42);
  const days: DayHealth[] = [];
  const now = new Date();
  for (let i = daysBack - 1; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i); d.setHours(0, 0, 0, 0);
    const k = dayKey(d);
    const wake = d.getTime() + (6.5 + rnd() * 1.5) * 3600000;
    const total = 330 + rnd() * 160; // 5h30 a 8h10
    const bed = wake - (total + 20 + rnd() * 25) * 60000;
    const segs: SleepSeg[] = [];
    let t = bed;
    const order: SleepStageName[] = ['light', 'deep', 'light', 'rem'];
    while (t < wake) {
      for (const s of order) {
        const len = (s === 'deep' ? 15 + rnd() * 35 * (t - bed < 3 * 3600000 ? 1 : 0.4) : s === 'rem' ? 10 + rnd() * 30 * (t - bed > 3 * 3600000 ? 1.4 : 0.6) : 20 + rnd() * 30) * 60000;
        const b = Math.min(wake, t + len);
        segs.push({ s, a: t, b }); t = b;
        if (rnd() < 0.18 && t < wake) { const e = Math.min(wake, t + (2 + rnd() * 8) * 60000); segs.push({ s: 'awake', a: t, b: e }); t = e; }
        if (t >= wake) break;
      }
    }
    const day: DayHealth = { date: k };
    applySleep(day, segs, i < 7);
    const isToday = i === 0;
    const frac = isToday ? Math.min(1, (now.getHours() + now.getMinutes() / 60) / 21) : 1;
    day.restingHr = Math.round(54 + rnd() * 8);
    day.hrv = Math.round(38 + rnd() * 30);
    day.avgHr = Math.round(day.restingHr + 14 + rnd() * 10);
    day.minHr = day.restingHr - 4;
    day.maxHr = Math.round(120 + rnd() * 50);
    day.steps = Math.round((4500 + rnd() * 9000) * frac);
    day.activeKcal = Math.round((250 + rnd() * 500) * frac);
    day.totalKcal = Math.round(1750 * Math.max(frac, 0.35) + day.activeKcal);
    day.distanceM = Math.round(day.steps * 0.76);
    day.floors = Math.round((3 + rnd() * 15) * frac);
    day.exerciseMin = Math.round((10 + rnd() * 60) * frac);
    day.spo2 = Math.round((95 + rnd() * 3.5) * 10) / 10;
    day.respRate = Math.round((13 + rnd() * 3) * 10) / 10;
    if (i % 7 === 0) day.vo2max = Math.round((42 + (daysBack - i) * 0.05 + rnd()) * 10) / 10;
    // Métricas que ainda não têm fonte real: só no modo exemplo, para as telas aparecerem completas
    day.bmr = Math.round(1780 + rnd() * 40);
    day.bodyEnergy = Math.round(35 + rnd() * 55);
    day.hydrationL = Math.round((1.2 + rnd() * 1.6) * 10) / 10;
    day.pai = Math.round(55 + rnd() * 50);
    if (i % 2 === 0) { day.waterPct = Math.round((55 + rnd() * 3) * 10) / 10; day.muscleKg = Math.round((36 + rnd() * 1.2) * 10) / 10; }
    if (i % 2 === 0) { day.weightKg = Math.round((82 - (daysBack - i) * 0.04 + rnd() * 0.6) * 10) / 10; day.bodyFatPct = Math.round((19 - (daysBack - i) * 0.03 + rnd() * 0.5) * 10) / 10; day.bmi = Math.round((day.weightKg / (1.78 * 1.78)) * 10) / 10; }
    days.push(day);
  }
  const t0 = new Date(now); t0.setHours(0, 0, 0, 0);
  const hr: HrPoint[] = [];
  for (let t = t0.getTime(); t <= now.getTime(); t += 5 * 60000) {
    const h = new Date(t).getHours() + new Date(t).getMinutes() / 60;
    const asleep = h < 7;
    const workout = h >= 18 && h < 19;
    hr.push({ t, bpm: Math.round(asleep ? 52 + rnd() * 6 : workout ? 120 + rnd() * 40 : 68 + rnd() * 22) });
  }
  const stepsByHour = new Array(24).fill(0).map((_, h) => (h < 7 || h > now.getHours() ? 0 : Math.round((h === 8 || h === 12 || h === 18 ? 900 : 250) + rnd() * 500)));
  return { days, today: { date: dayKey(t0), hr, stepsByHour } };
}

// ---------- API pública ----------
export async function getStatus(): Promise<Status> {
  if (PROVIDER === 'apple') return hkStatus();
  if (PROVIDER === 'healthconnect') return hcStatus();
  return 'unsupported';
}

export async function connect(): Promise<boolean> {
  try {
    const ok = PROVIDER === 'apple' ? await hkConnect() : PROVIDER === 'healthconnect' ? await hcConnect() : false;
    if (ok) { await store.ready(); store.update({ connected: true, sample: false }); await store.sync(); }
    return ok;
  } catch { return false; }
}

export function disconnect() { store.disconnect(); }
export function setWriteWorkouts(v: boolean) { store.update({ writeWorkouts: v }); }
/** Dados de exemplo liberados pelo app (só em desenvolvimento, `configureHealth({ sampleData })`). Padrão: não. */
let SAMPLE_ALLOWED = false;
export function setSampleAllowed(v: boolean) { SAMPLE_ALLOWED = v; }
export const sampleAllowed = () => SAMPLE_ALLOWED;
export function setSample(v: boolean) { if (SAMPLE_ALLOWED || !v) store.update({ sample: v }); }
export function setGoals(g: Partial<Goals>) { store.update((s) => ({ goals: { ...s.goals, ...g } })); }
/** Guarda a ordem e o que está oculto na tela Hoje (só neste aparelho). */
export function setLayout(p: Partial<HomeLayout>) { store.update((s) => ({ layout: { ...s.layout, ...p } })); }
export function setDash(dash: DashItem[] | undefined) { store.update({ dash }); }
export function resetLayout() { store.update({ layout: EMPTY_LAYOUT }); }

/** Abre o app do sistema para gerenciar as permissões (lá o usuário revoga de verdade). */
export function openSystemSettings() {
  if (PROVIDER === 'healthconnect' && HC) { try { HC.openHealthConnectSettings(); return; } catch {} }
  if (PROVIDER === 'apple') { Linking.openURL('x-apple-health://').catch(() => Linking.openSettings()); return; }
  Linking.openSettings();
}
export function installHealthConnect() {
  Linking.openURL('market://details?id=com.google.android.apps.healthdata').catch(() => Linking.openURL('https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata'));
}

const store = createHealthStore({
  storage: AsyncStorage,
  key: () => KEY,
  platform: {
    status: getStatus,
    access: PROVIDER === 'healthconnect' ? hcAccess : undefined,
    fetch: (startMs, endMs, granted) => (PROVIDER === 'apple' ? hkFetch(startMs, endMs) : hcFetch(startMs, endMs, granted)),
  },
});

/**
 * Sincroniza e ACUMULA no aparelho. Sem `days`: a 1ª vez lê 180 dias (histórico), as seguintes só 30 (os dias
 * mais antigos já estão guardados). Uma sincronização por vez.
 */
export async function sync(days?: number): Promise<boolean> {
  // Na mão: Health Connect / Apple Health e a pulseira, juntos. false = há pulseira pareada e não deu para ler.
  const [, band] = await Promise.all([store.sync(days), refreshBand(true)]);
  return band;
}
/** Estado guardado agora (para comparar antes e depois de sincronizar). */
export const healthSnapshot = () => store.get();

/** Medições da pulseira do app ("Medir tudo") dentro do intervalo, como pontos de um gráfico. */
async function bandPoints(kind: 'heartRate' | 'spo2', startMs: number, endMs: number): Promise<{ t: number; v: number }[]> {
  const measured = (await readBandVitals()).filter((x) => x.at >= startMs && x.at <= endMs && x[kind] != null).map((x) => ({ t: x.at, v: x[kind]! }));
  // FC também do histórico da pulseira (de 5 em 5 min)
  const hist = kind === 'heartRate' ? bandHr(await readBandSeries(), startMs, endMs).map((p) => ({ t: p.t, v: p.bpm })) : [];
  return [...measured, ...hist];
}

/** Batimentos durante um treino (início/fim), com as medições da pulseira do app. null = sem dados ou sem conexão. */
export async function workoutHeartRate(startMs: number, endMs: number): Promise<WorkoutHr | null> {
  await store.ready();
  const band = await bandPoints('heartRate', startMs, endMs);
  const withBand = (pts: HrPoint[]) => summarizeWorkoutHr([...pts, ...band.map((p) => ({ t: p.t, bpm: p.v }))].sort((a, b) => a.t - b.t), startMs, endMs);
  if (!store.get().connected || (await getStatus()) !== 'ready') return band.length ? withBand([]) : null;
  const start = new Date(startMs), end = new Date(endMs);
  const points: HrPoint[] = [];
  try {
    if (PROVIDER === 'apple') {
      const rows = await HK!.queryQuantitySamples('HKQuantityTypeIdentifierHeartRate', { limit: 0, ascending: true, unit: 'count/min', filter: { date: { startDate: start, endDate: end } } });
      for (const r of rows as readonly any[]) points.push({ t: new Date(r.startDate).getTime(), bpm: Math.round(r.quantity) });
    } else {
      eachHcHrSample(await hcRead('HeartRate', start, end))((t, bpm) => points.push({ t, bpm }));
    }
  } catch { return band.length ? withBand([]) : null; }
  return withBand(points);
}

/** Oxigenação durante um intervalo (a noite). null = sem dados, sem permissão ou sem conexão. */
export async function intervalSpo2(startMs: number, endMs: number): Promise<Series | null> {
  await store.ready();
  const band = await bandPoints('spo2', startMs, endMs);
  if (!store.get().connected || (await getStatus()) !== 'ready') return band.length ? summarizeSpo2(band, startMs, endMs) : null;
  const start = new Date(startMs), end = new Date(endMs);
  const points: Point[] = [...band];
  try {
    if (PROVIDER === 'apple') {
      const rows = await HK!.queryQuantitySamples('HKQuantityTypeIdentifierOxygenSaturation', { limit: 0, ascending: true, unit: '%', filter: { date: { startDate: start, endDate: end } } });
      for (const r of rows as readonly any[]) points.push({ t: new Date(r.startDate).getTime(), v: pct(r.quantity)! });
    } else {
      for (const r of await hcRead('OxygenSaturation', start, end)) points.push({ t: new Date(r.time).getTime(), v: r.percentage });
    }
  } catch { return null; }
  return summarizeSpo2(points, startMs, endMs);
}

/** Leituras de VFC num intervalo (a noite), cada uma com a hora. iOS = SDNN, Android = RMSSD. null = sem dados ou sem conexão. */
export async function intervalHrv(startMs: number, endMs: number): Promise<Series | null> {
  await store.ready();
  if (!store.get().connected || (await getStatus()) !== 'ready') return null;
  const start = new Date(startMs), end = new Date(endMs);
  const points: Point[] = [];
  try {
    if (PROVIDER === 'apple') {
      const rows = await HK!.queryQuantitySamples('HKQuantityTypeIdentifierHeartRateVariabilitySDNN', { limit: 0, ascending: true, unit: 'ms', filter: { date: { startDate: start, endDate: end } } });
      for (const r of rows as readonly any[]) points.push({ t: new Date(r.startDate).getTime(), v: Math.round(r.quantity) });
    } else {
      for (const r of await hcRead('HeartRateVariabilityRmssd', start, end)) points.push({ t: new Date(r.time).getTime(), v: Math.round(r.heartRateVariabilityMillis) });
    }
  } catch { return null; }
  return summarizeHrv(points, startMs, endMs);
}

/** Leituras de respiração com hora entre dois instantes (a noite), lidas na hora; null se não conectado ou sem leituras. */
export async function intervalResp(startMs: number, endMs: number): Promise<Series | null> {
  await store.ready();
  if (!store.get().connected || (await getStatus()) !== 'ready') return null;
  const start = new Date(startMs), end = new Date(endMs);
  const points: Point[] = [];
  try {
    if (PROVIDER === 'apple') {
      const rows = await HK!.queryQuantitySamples('HKQuantityTypeIdentifierRespiratoryRate', { limit: 0, ascending: true, unit: 'count/min', filter: { date: { startDate: start, endDate: end } } });
      for (const r of rows as readonly any[]) points.push({ t: new Date(r.startDate).getTime(), v: Math.round(r.quantity * 10) / 10 });
    } else {
      for (const r of await hcRead('RespiratoryRate', start, end)) points.push({ t: new Date(r.time).getTime(), v: Math.round(r.rate * 10) / 10 });
    }
  } catch { return null; }
  return summarizeResp(points, startMs, endMs);
}

/** Soma por hora (24 valores) de uma métrica de atividade num dia, lida na hora; null se não conectado ou se falhar. */
export async function hourlyOf(kind: HourlyKind, day: string): Promise<number[] | null> {
  await store.ready();
  // passos da pulseira do app: hora a hora vale o maior dos dois lados
  const band = kind === 'steps' ? bandHourlySteps(await readBandSeries(), day) : null;
  if (!store.get().connected || (await getStatus()) !== 'ready') return band;
  return maxHourly(await sourceHourly(kind, day), band);
}

async function sourceHourly(kind: HourlyKind, day: string): Promise<number[] | null> {
  // Meia-noite a meia-noite LOCAL (23 h ou 25 h na troca do horário de verão)
  const [s0, s1] = dayBounds(day);
  const start = new Date(s0), end = new Date(Math.min(Date.now(), s1));
  const rows: { t: number; v: number }[] = [];
  try {
    if (PROVIDER === 'apple') {
      const ids: Record<HourlyKind, [string, string][]> = {
        steps: [['HKQuantityTypeIdentifierStepCount', 'count']], distance: [['HKQuantityTypeIdentifierDistanceWalkingRunning', 'm']],
        activeCal: [['HKQuantityTypeIdentifierActiveEnergyBurned', 'kcal']], floors: [['HKQuantityTypeIdentifierFlightsClimbed', 'count']],
        exercise: [['HKQuantityTypeIdentifierAppleExerciseTime', 'min']],
        calories: [['HKQuantityTypeIdentifierActiveEnergyBurned', 'kcal'], ['HKQuantityTypeIdentifierBasalEnergyBurned', 'kcal']],
      };
      for (const [id, unit] of ids[kind]) {
        const hk = (await HK!.queryStatisticsCollectionForQuantity(id as any, ['cumulativeSum'] as any, start, { hour: 1 } as any, { filter: { date: { startDate: start, endDate: end } }, unit } as any)) as any[];
        hk.forEach((r) => { if (r.startDate && r.sumQuantity) rows.push({ t: new Date(r.startDate).getTime(), v: r.sumQuantity.quantity }); });
      }
    } else {
      const map: Record<HourlyKind, [string, (x: any) => number | undefined]> = {
        steps: ['Steps', (x) => x.COUNT_TOTAL], distance: ['Distance', (x) => x.DISTANCE?.inMeters],
        activeCal: ['ActiveCaloriesBurned', (x) => x.ACTIVE_CALORIES_TOTAL?.inKilocalories], calories: ['TotalCaloriesBurned', (x) => x.ENERGY_TOTAL?.inKilocalories],
        floors: ['FloorsClimbed', (x) => x.FLOORS_CLIMBED_TOTAL],
        exercise: ['ExerciseSession', (x) => (x.EXERCISE_DURATION_TOTAL?.inSeconds ?? 0) / 60],
      };
      const [type, get] = map[kind];
      const hc: any[] = await HC!.aggregateGroupByDuration({ recordType: type, timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() }, timeRangeSlicer: { duration: 'HOURS', length: 1 } } as any);
      hc.forEach((r) => rows.push({ t: new Date(r.startTime).getTime(), v: get(r.result ?? {}) ?? 0 }));
    }
  } catch { return null; }
  return bucketHours(rows, s0, s1).map((v) => Math.round(v));
}

/** Grava o treino terminado no Apple Saúde / Health Connect (musculação). Falha em silêncio. */
export async function saveWorkout(startMs: number, endMs: number, title: string): Promise<boolean> {
  await store.ready(); // o treino pode terminar antes de qualquer tela de saúde ter aberto
  const { connected, writeWorkouts } = store.get();
  if (!WRITES_WORKOUTS || !connected || !writeWorkouts || endMs <= startMs || (await getStatus()) !== 'ready') return false;
  try {
    if (PROVIDER === 'apple') {
      await HK!.saveWorkoutSample(HK!.WorkoutActivityType.traditionalStrengthTraining, [], new Date(startMs), new Date(endMs), undefined, { HKWorkoutBrandName: title } as any);
    } else {
      // 70 = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
      await HC!.insertRecords([{ recordType: 'ExerciseSession', exerciseType: 70, title, startTime: new Date(startMs).toISOString(), endTime: new Date(endMs).toISOString() } as any]);
    }
    return true;
  } catch { return false; }
}

// ---------- Indicadores calculados: moram em core/indicators (mesmo número em toda tela e no Coach) ----------
export { HR_ZONES, hrZones, maxHrFor, sleepEfficiency, sleepScore, stageShares, typicalRange, typicalStatus, readinessInfo, stressEstimate, stressState, pctOfGoal } from './core/indicators';
export type { ReadinessInfo, TypicalKey } from './core/indicators';

/**
 * Prontidão 0-100 (sono 45%, VFC 35%, FC em repouso 20% contra a média dos 14 dias anteriores, mínimo 3 dias).
 * Sem nota (sem dado ou formando a base) = null. Detalhes e partes em `readinessInfo`.
 */
export function readiness(days: DayHealth[], date = todayKey(), goalMin = DEFAULT_GOALS.sleepMin) {
  const r = readinessInfo(days, date, goalMin);
  if (r.score == null || !r.label || !r.today) return null;
  return { score: r.score, label: r.label, today: r.today, hrvBase: r.hrvBase, rhrBase: r.rhrBase, parts: r.parts, missing: r.missing };
}

/** Diferença de `date` para a média dos 14 dias anteriores (mínimo 3 dias), para setas ↑↓. */
export function vsBaseline(days: DayHealth[], date: string, f: (d: DayHealth) => number | undefined) {
  return vsBase(days, date, f);
}

/** Regularidade do sono: desvio médio (min) do horário de dormir nas últimas noites. Menor = melhor. */
export function bedtimeConsistency(days: DayHealth[], n = 7) {
  const bt = days.filter((d) => d.bedtime).slice(-n).map((d) => { const x = new Date(d.bedtime!); let m = x.getHours() * 60 + x.getMinutes(); if (m < 12 * 60) m += 24 * 60; return m; });
  if (bt.length < 3) return null;
  const m = avg(bt)!;
  return Math.round(avg(bt.map((x) => Math.abs(x - m)))!);
}

export const fmtSleep = (m?: number) => (m == null ? '–' : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`);
export const fmtClock = (ms?: number) => (ms == null ? '–' : `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`);
export const fmtKm = (m?: number) => (m == null ? '–' : `${(m / 1000).toFixed(m >= 10000 ? 1 : 2)} km`);

/** Dia escolhido na tela Hoje: as telas de detalhe mostram esse mesmo dia (não é guardado no aparelho). */
let selDay: string | null = null;
const selSubs = new Set<() => void>();
export function setSelDay(k: string | null) { selDay = k; selSubs.forEach((f) => f()); }

let shown: { days: DayHealth[]; denied: Saved['denied']; water?: Saved['water']; band?: BandSeries; out: DayHealth[] } | null = null;
let shownToday: { today: Intraday | null; band: BandSeries; day: string; out: Intraday | null } | null = null;
/** Hoje com a pulseira, o mesmo objeto enquanto nada muda (as telas comparam por referência). */
function todayWithBand(today: Intraday | null) {
  const day = todayKey();
  if (shownToday?.today !== today || shownToday.band !== band || shownToday.day !== day) shownToday = { today, band, day, out: withBandToday(today, band, day) };
  return shownToday.out;
}
/** Dias sem os dados dos tipos sem permissão (mesma lista enquanto nada mudar). */
function shownDays(s: Saved) {
  if (shown?.days !== s.days || shown.denied !== s.denied || shown.water !== s.water || shown.band !== band) {
    const out = withBandDays(withWater(visibleDays(s.days, s.denied), s.water), band);
    shown = { days: s.days, denied: s.denied, water: s.water, band, out };
  }
  return shown.out;
}

/* Pulseira do app: FC e passos guardados, lidos ao abrir a Saúde e somados aos dias e a hoje. */
let band: BandSeries = EMPTY_BAND;
let bandPaired = false;
let bandOkAt = 0, bandFailAt = 0;
let bandQueue: Promise<unknown> = Promise.resolve();
const bandFailed = () => bandPaired && bandFailAt > bandOkAt;
const bandState = () => ({ paired: bandPaired, hasData: hasBandData(band) });
/** Com a pulseira pareada ou com dados, o exemplo guardado é desligado (como ao conectar o Health Connect). */
async function bandTurnsSampleOff() {
  await store.ready();
  if (sampleOffByBand(store.get().sample, bandState())) store.update({ sample: false });
}
/**
 * Relê o guardado da pulseira e, na hora certa (`bandDue`) ou na mão (`force`), lê a pulseira. Uma leitura por vez.
 * false = há pulseira pareada e não deu para ler (as telas avisam, em vez de mostrar dado velho calado).
 */
export function refreshBand(force = false): Promise<boolean> {
  const run = bandQueue.then(() => readBand(force));
  bandQueue = run.catch(() => {});
  return run;
}

async function readBand(force: boolean): Promise<boolean> {
  const set = (x: BandSeries | null) => { if (x && x !== band && (x.hr.length !== band.hr.length || x.steps.length !== band.steps.length || x.hr.at(-1)?.t !== band.hr.at(-1)?.t || x.steps.at(-1)?.steps !== band.steps.at(-1)?.steps)) { band = x; selSubs.forEach((f) => f()); } };
  // Pulseira pareada conta como dispositivo (sem a tela de conectar por cima). Pareada uma vez, fica pareada até o app
  // reabrir: assim bandInfo (que pode ler a bateria por Bluetooth) roda só enquanto não há pulseira.
  if (!bandPaired && (await bandInfo())) { bandPaired = true; selSubs.forEach((f) => f()); }
  set(await readBandSeries());
  await bandTurnsSampleOff();
  // App sem leitura do histórico da pulseira pelo módulo (o Reps): nada a ler, então nunca "falhou" (antes o aviso ficava para sempre)
  if (!canSyncBand()) return true;
  if (!bandDue({ now: Date.now(), ok: bandOkAt, failed: bandFailAt, force })) return !bandFailed();
  const read = await syncBandSeries();
  if (read) {
    bandOkAt = Date.now();
    set(read);
    await syncStress(); // junto, na mesma hora (a pulseira só guarda o estresse de hoje)
  } else bandFailAt = Date.now();
  await bandTurnsSampleOff();
  selSubs.forEach((f) => f());
  return !bandFailed();
}

/** Junta a água anotada no app aos dias (cria o dia se ainda não existir). */
function withWater(days: DayHealth[], water?: Record<string, number>): DayHealth[] {
  if (!water || !Object.keys(water).length) return days;
  const out = days.map((d) => (water[d.date] != null ? { ...d, hydrationL: water[d.date] } : d));
  for (const [date, l] of Object.entries(water)) if (!out.some((d) => d.date === date)) out.push({ date, hydrationL: l } as DayHealth);
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
/** Soma (ou tira, com valor negativo) água anotada no dia. */
export function addWater(date: string, liters: number) {
  store.update((s) => { const cur = s.water?.[date] ?? 0; const v = Math.max(0, Math.round((cur + liters) * 100) / 100); return { water: { ...s.water, [date]: v }, waterLog: logWater(s.waterLog, date, liters, Date.now()) }; });
}

export type HealthView = Saved & { isSample: boolean; hasData: boolean; selDate: string; /** há pulseira pareada e a última leitura falhou */ bandFailed?: boolean };
let sampleCache: { key: string; data: ReturnType<typeof sampleData> } | null = null;
/** Dados de exemplo do dia (gerados uma vez por dia, fora do render). */
function sampleForToday() {
  const key = todayKey();
  if (sampleCache?.key !== key) sampleCache = { key, data: sampleData() };
  return sampleCache.data;
}

/** Estado da integração para as telas. Carrega do aparelho e sincroniza se conectado; exemplo só no app de teste (`sampleData`). */
export function useHealth(): HealthView {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    selSubs.add(f);
    const off = store.subscribe(f);
    let on = true;
    const wake = () => {
      store.ready().then(() => {
        if (on) f();
        const x = store.get();
        // conta também a tentativa que falhou, para não reler a cada tela aberta
        if (x.connected && Date.now() - Math.max(x.syncedAt ?? 0, x.attemptAt ?? 0) > 30 * 60000) store.sync();
      });
      refreshBand();
    };
    wake();
    // voltar ao app lê de novo (a aba fica montada: só abrir a tela uma vez deixava o dia parado na manhã)
    const back = AppState.addEventListener('change', (st) => { if (st === 'active') wake(); });
    return () => { on = false; selSubs.delete(f); off(); back.remove(); };
  }, []);
  const state = store.get();
  // Dado real da pulseira nunca fica escondido pelo exemplo (Rod, 14/12)
  if (sampleShown(state, bandState(), SAMPLE_ALLOWED)) {
    const data = sampleForToday();
    return { ...state, days: data.days, today: data.today, isSample: true, hasData: true, selDate: selDay ?? todayKey() };
  }
  const days = shownDays(state);
  const today = todayWithBand(state.today);
  return { ...state, days, today, isSample: false, hasData: hasDevice(state.connected, days.length, bandState()), bandFailed: bandFailed(), selDate: selDay ?? todayKey() };
}
