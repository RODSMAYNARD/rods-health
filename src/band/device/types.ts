/**
 * Tipos NORMALIZADOS do módulo de pulseiras (independentes de marca e do app).
 * Qualquer driver novo devolve estes tipos.
 */

export interface Battery {
  /** 0-100 */
  level: number;
  /** experimental: não mostrar ao usuário */
  chargingExperimental: boolean;
}

export interface HeartRateSample {
  /** segundos desde 1970 (UTC) */
  time: number;
  bpm: number;
}

/** Pressão arterial medida pela pulseira (estimativa de pulso; não é um aparelho médico). */
export interface BloodPressure {
  /** mmHg */
  systolic: number;
  /** mmHg */
  diastolic: number;
  /** bpm medido junto, quando a pulseira informa */
  heartRate: number | null;
}

export interface StepsInterval {
  /** AAAA-MM-DD (data informada pela pulseira) */
  date: string;
  /** bloco do dia, em unidades de 15 min (0 = 00:00) */
  slot: number;
  /** minutos desde 00:00 do início do intervalo */
  startMinute: number;
  steps: number;
  distanceM: number;
}

export interface DaySteps {
  date: string;
  steps: number;
  distanceM: number;
  intervals: StepsInterval[];
}
