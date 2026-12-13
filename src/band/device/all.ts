/** "Medir tudo" (desenho aprovado pelo Rod em 13/12/2026): pressão (que traz a FC) e depois a oxigenação, um após o outro. */
import type { HealthBandDriver } from './qc/driver';
import type { BloodPressure } from './types';

export interface AllReadings {
  heartRate: number | null;
  spo2: number | null;
  bloodPressure: BloodPressure | null;
}

/** Nada medido: a tela mostra o erro em vez dos três traços. */
export const isEmptyReadings = (r: AllReadings) => r.heartRate == null && r.spo2 == null && r.bloodPressure == null;

export async function measureAll(d: HealthBandDriver): Promise<AllReadings> {
  const bloodPressure = await d.measureBloodPressure();
  // a pulseira não mede duas coisas ao mesmo tempo: a oxigenação só depois da pressão
  const spo2 = d.measureSpo2 ? await d.measureSpo2() : null;
  const heartRate = bloodPressure?.heartRate ?? (await d.measureHeartRate());
  return { heartRate, spo2, bloodPressure };
}
