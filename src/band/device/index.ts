/**
 * Módulo de pulseiras do Rod's Health (portátil: Reps, ProteinWay…).
 * Depende só de React Native (permissões Android) e, opcionalmente, de `react-native-ble-plx` (carregado com try/require).
 * Nada de telas, tema, Supabase ou i18n do app aqui dentro.
 */
import { createBleManager } from './qc/bleClient';
import { QcBandDriver, type HealthBandDriver } from './qc/driver';
import type { DaySteps } from './types';

export type { Battery, BloodPressure, DaySteps, HeartRateSample, StepsInterval } from './types';
export {
  BandError, QcBandDriver, STRESS_CONFIRMED, isSupportedName, normalizeAddress,
  type BandDevice, type BleManagerLike, type HealthBandDriver, type QcDriverOptions,
} from './qc/driver';
export { bleAvailable, createBleManager, ensureBlePermissions } from './qc/bleClient';
export { addReading, mergeStressDay, shouldAutoMeasure, AUTO_MEASURE_AFTER_MS, type BloodPressureReading, type StressDay } from './history';
export { measureAll, isEmptyReadings, type AllReadings } from './all';
export { measureInBackground, BACKGROUND_MEASURE_AFTER_MS, type BackgroundMeasure } from './background';

/** Cria o driver da pulseira QC (H59…) ou null se o Bluetooth nativo não existe (Expo Go, web, build sem o módulo). */
export function createBandDriver(): HealthBandDriver | null {
  const ble = createBleManager();
  return ble ? new QcBandDriver(ble) : null;
}

/** Dia mais relevante para mostrar: o de hoje (AAAA-MM-DD local) ou o mais recente que a pulseira mandou. */
export function pickDay(days: DaySteps[], todayIso: string) {
  return days.find((d) => d.date === todayIso) ?? days[days.length - 1] ?? null;
}
