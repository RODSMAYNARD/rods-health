/**
 * Uma medição de pressão sem ninguém olhando (tarefa em segundo plano do app).
 * Só a regra: quem agenda e quem guarda o histórico é o app.
 */
import type { HealthBandDriver } from './qc/driver';
import { shouldAutoMeasure, type BloodPressureReading } from './history';

/** Em segundo plano: não medir se já houve medição há menos que isto (o sistema roda "de hora em hora" com folga). */
export const BACKGROUND_MEASURE_AFTER_MS = 45 * 60 * 1000;

export type BackgroundMeasure =
  | { outcome: 'measured'; reading: BloodPressureReading }
  | { outcome: 'recent' | 'no-reading' | 'failed' };

export async function measureInBackground(
  driver: HealthBandDriver, deviceId: string, history: BloodPressureReading[], now: () => number = Date.now,
): Promise<BackgroundMeasure> {
  if (!shouldAutoMeasure(history, now(), BACKGROUND_MEASURE_AFTER_MS)) return { outcome: 'recent' };
  // conexão já aberta pela tela: usa e não derruba
  const ours = !driver.connected;
  try {
    if (ours) await driver.connect(deviceId);
    const r = await driver.measureBloodPressure();
    return r ? { outcome: 'measured', reading: { ...r, at: now() } } : { outcome: 'no-reading' };
  } catch {
    return { outcome: 'failed' };
  } finally {
    if (ours) await driver.disconnect().catch(() => {});
  }
}
