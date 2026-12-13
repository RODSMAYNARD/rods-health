/**
 * Interpretação dos quadros CONFIRMADOS (valores conferidos contra o log real da pulseira).
 * Tudo que for inferido está marcado `experimental` e NÃO deve ser mostrado ao usuário.
 */
import type { Battery, DaySteps, HeartRateSample, StepsInterval } from '../types';
import { assertFrame, fromBcd, OP, REALTIME } from './protocol';

export type { Battery, DaySteps, HeartRateSample, StepsInterval };

export function parseBattery(frame: ArrayLike<number>): Battery {
  const f = assertFrame(frame);
  if (f[0] !== OP.BATTERY) throw new Error('não é resposta de bateria');
  return { level: Math.min(100, f[1]), chargingExperimental: f[2] === 1 };
}

/** Resposta ao `01` (hora): só serve de "ok" para a fila. Conteúdo não interpretado. */
export function isTimeAck(frame: ArrayLike<number>): boolean {
  return frame[0] === OP.SET_TIME;
}

// ---------- passos (43) ----------

export interface StepsFrameHeader { kind: 'header'; totalPackets: number }
export interface StepsFrameEmpty { kind: 'empty' }
export interface StepsIntervalFrame {
  kind: 'interval';
  /** AAAA-MM-DD (data que a própria pulseira informa). */
  date: string;
  /** Posição do intervalo no dia, em blocos de 15 minutos (0 = 00:00). */
  slot: number;
  /** Minutos desde 00:00 do início do intervalo (slot × 15). */
  startMinute: number;
  /** Número do pacote (0 a total-1) e total de pacotes do dia. */
  packet: number;
  totalPackets: number;
  steps: number;
  /** Metros. Confirmado como campo; unidade (m) por conferir na pulseira real. */
  distanceM: number;
  /** experimental: valor bruto do campo de calorias (parece centi-kcal). Não mostrar ao usuário. */
  caloriesRawExperimental: number;
}
export type StepsFrame = StepsFrameHeader | StepsFrameEmpty | StepsIntervalFrame;

const u16 = (f: Uint8Array, i: number) => f[i] | (f[i + 1] << 8);
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * `43 AA MM DD slot pacote total kcal(2 LE) passos(2 LE) dist(2 LE)`.
 * Também existe `43 f0 <total>…` (cabeçalho do envio) e `43 ff…` (sem dados).
 */
export function parseSteps(frame: ArrayLike<number>): StepsFrame {
  const f = assertFrame(frame);
  if (f[0] !== OP.STEPS) throw new Error('não é resposta de passos');
  if (f[1] === 0xf0) return { kind: 'header', totalPackets: f[2] };
  if (f[1] === 0xff) return { kind: 'empty' };
  const yy = fromBcd(f[1]);
  const slot = f[4];
  return {
    kind: 'interval',
    date: `20${pad(yy)}-${pad(fromBcd(f[2]))}-${pad(fromBcd(f[3]))}`,
    slot,
    startMinute: slot * 15,
    packet: f[5],
    totalPackets: f[6],
    caloriesRawExperimental: u16(f, 7),
    steps: u16(f, 9),
    distanceM: u16(f, 11),
  };
}

/** Agrupa intervalos por data (ignora duplicados do mesmo slot, vale o último recebido). */
export function summarizeSteps(frames: StepsFrame[]): DaySteps[] {
  const byDate = new Map<string, Map<number, StepsIntervalFrame>>();
  for (const fr of frames) {
    if (fr.kind !== 'interval') continue;
    let m = byDate.get(fr.date);
    if (!m) byDate.set(fr.date, (m = new Map()));
    m.set(fr.slot, fr);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, m]) => {
      const intervals: StepsInterval[] = [...m.values()].sort((a, b) => a.slot - b.slot)
        .map((i) => ({ date: i.date, slot: i.slot, startMinute: i.startMinute, steps: i.steps, distanceM: i.distanceM }));
      return { date, intervals, steps: intervals.reduce((s, i) => s + i.steps, 0), distanceM: intervals.reduce((s, i) => s + i.distanceM, 0) };
    });
}

// ---------- frequência cardíaca ----------

/** Resposta ao `69 01`: byte 3 = bpm; 0 enquanto mede. Byte 2 = erro (0 = ok). Confirmado (ex.: `69 01 00 4b` = 75 bpm). */
export interface HeartRealtime { type: number; error: number; bpm: number }

export function parseHeartRealtime(frame: ArrayLike<number>): HeartRealtime {
  const f = assertFrame(frame);
  if (f[0] !== OP.HEART_REALTIME) throw new Error('não é resposta de FC em tempo real');
  return { type: f[1], error: f[2], bpm: f[3] };
}

/**
 * Resposta ao `69 05` (pressão arterial): `69 05 <erro> <FC> <sistólica> <diastólica> <2 bytes que variam> 00…`.
 * Enquanto mede, sistólica e diastólica vêm 0. Confirmado com duas medições do app de referência (108/68 e 109/74).
 */
export interface BloodPressureRealtime { error: number; heartRate: number; systolic: number; diastolic: number }

export function parseBloodPressure(frame: ArrayLike<number>): BloodPressureRealtime {
  const f = assertFrame(frame);
  if (f[0] !== OP.HEART_REALTIME || f[1] !== REALTIME.BLOOD_PRESSURE) throw new Error('não é resposta de pressão arterial');
  return { error: f[2], heartRate: f[3], systolic: f[4], diastolic: f[5] };
}

/** Oxigenação plausível (descarta lixo): 70-100 %. A resposta ao `69 03` usa o mesmo formato da FC (byte 3 = valor). */
export function isPlausibleSpo2(v: number): boolean {
  return v >= 70 && v <= 100;
}

/** Valor plausível (descarta lixo): sistólica 60-260, diastólica 30-160 e sistólica maior que a diastólica. */
export function isPlausibleBloodPressure(systolic: number, diastolic: number): boolean {
  return systolic >= 60 && systolic <= 260 && diastolic >= 30 && diastolic <= 160 && systolic > diastolic;
}

/**
 * Histórico de FC (`15`), pacotes em sequência:
 *  - pacote 0: `15 00 <total pacotes> <intervalo em min>` (no log: 24 pacotes, 5 min);
 *  - pacote 1: `15 01 <timestamp LE 4> <9 valores>`;
 *  - pacote n≥2: `15 n <13 valores>`. Valor 0 = sem medição.
 */
export type HeartHistoryFrame =
  | { kind: 'meta'; totalPackets: number; intervalMin: number }
  | { kind: 'start'; timestamp: number; values: number[] }
  | { kind: 'data'; packet: number; values: number[] }
  | { kind: 'empty' };

export function parseHeartHistory(frame: ArrayLike<number>): HeartHistoryFrame {
  const f = assertFrame(frame);
  if (f[0] !== OP.HEART_HISTORY) throw new Error('não é resposta de histórico de FC');
  const n = f[1];
  if (n === 0xff) return { kind: 'empty' };
  if (n === 0) return { kind: 'meta', totalPackets: f[2], intervalMin: f[3] };
  if (n === 1) {
    const ts = (f[2] | (f[3] << 8) | (f[4] << 16) | (f[5] << 24)) >>> 0;
    return { kind: 'start', timestamp: ts, values: Array.from(f.slice(6, 15)) };
  }
  return { kind: 'data', packet: n, values: Array.from(f.slice(2, 15)) };
}

/** Monta as amostras (só valores > 0) a partir dos quadros do histórico, na ordem recebida. */
/**
 * `anchor` (segundos) = início do dia pedido. Com ele, a posição 0 vale 00:00 desse dia, como no estresse, em vez do
 * horário que vem no pacote 1 (a H59 pode mandar a hora local como se fosse UTC). NÃO confirmado na pulseira (13/12/2026).
 */
export function buildHeartSamples(frames: HeartHistoryFrame[], anchor?: number): HeartRateSample[] {
  let interval = 5;
  let start = 0;
  const slots: number[] = [];
  for (const fr of frames) {
    if (fr.kind === 'meta') interval = fr.intervalMin || 5;
    else if (fr.kind === 'start') { start = fr.timestamp; slots[0] = 0; fr.values.forEach((v, i) => (slots[i] = v)); }
    else if (fr.kind === 'data') fr.values.forEach((v, i) => (slots[9 + (fr.packet - 2) * 13 + i] = v));
  }
  const out: HeartRateSample[] = [];
  const t0 = anchor ?? start;
  slots.forEach((v, i) => { if (v > 0) out.push({ time: t0 + i * interval * 60, bpm: v }); });
  return out;
}

/**
 * Estresse do dia (`37`):
 *  - pacote 0: `37 00 <total pacotes> <intervalo em min>` (no log: 5 pacotes, 30 min);
 *  - pacote 1: `37 01 <dia> <12 valores>`;
 *  - pacote n≥2: `37 n <13 valores>`. Valor 0 = sem leitura. O primeiro valor é o das 00:00.
 */
export type StressHistoryFrame =
  | { kind: 'meta'; totalPackets: number; intervalMin: number }
  | { kind: 'data'; index: number; values: number[] }
  | { kind: 'empty' };

export function parseStressHistory(frame: ArrayLike<number>): StressHistoryFrame {
  const f = assertFrame(frame);
  if (f[0] !== OP.STRESS_HISTORY) throw new Error('não é resposta de estresse');
  const n = f[1];
  if (n === 0xff) return { kind: 'empty' };
  if (n === 0) return { kind: 'meta', totalPackets: f[2], intervalMin: f[3] };
  return { kind: 'data', index: n, values: Array.from(f.slice(n === 1 ? 3 : 2, 15)) };
}

/** Junta os quadros em 48 valores de 30 min (0 = sem leitura). Sem nenhum pacote de dados, devolve []. */
export function buildStressSlots(frames: StressHistoryFrame[]): number[] {
  const slots = new Array<number>(48).fill(0);
  let got = false;
  for (const fr of frames) {
    if (fr.kind === 'meta' && fr.intervalMin !== 30) return [];
    if (fr.kind !== 'data') continue;
    got = true;
    const first = fr.index === 1 ? 0 : 12 + (fr.index - 2) * 13;
    fr.values.forEach((v, i) => { if (first + i < 48) slots[first + i] = v <= 100 ? v : 0; });
  }
  return got ? slots : [];
}
