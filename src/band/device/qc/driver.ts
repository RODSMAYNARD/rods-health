/**
 * Driver da pulseira QC (H59_9302). O gerenciador BLE (`react-native-ble-plx`) é INJETADO,
 * então tudo aqui roda em teste com um mock, sem Bluetooth real.
 *
 * No Android os apps do mesmo celular DIVIDEM a conexão: dá para conectar com QWatch PRO ou Gadgetbridge
 * ligados (testado). Mas a pulseira conectada para de aparecer na busca; aí o primeiro pareamento é pelo
 * endereço. Como todos recebem as notificações uns dos outros, filtramos por comando e tipo de medição.
 * Só enviamos comandos confirmados no log (hora, bateria, passos, histórico de FC, FC em tempo real).
 */
import {
  buildHeartSamples, buildStressSlots, isPlausibleBloodPressure, isPlausibleSpo2, parseBattery, parseBloodPressure, parseHeartHistory, parseHeartRealtime, parseSteps, parseStressHistory, summarizeSteps,
  type HeartHistoryFrame, type StepsFrame,
} from './parsers';
import type { Battery, BloodPressure, DaySteps, HeartRateSample } from '../types';
import {
  cmdBattery, cmdBloodPressureStart, cmdHeartHistory, cmdHeartRealtimeStart, cmdRealtimeStop, cmdSetTime, cmdSpo2Start, cmdSteps, cmdStressHistory, fromBase64, isValidFrame, toBase64, OP, REALTIME,
  QC_BIG_NOTIFY_UUID, QC_BIG_SERVICE_UUID, QC_NOTIFY_UUID, QC_SERVICE_UUID, QC_WRITE_UUID,
} from './protocol';

// ---------- o que usamos do react-native-ble-plx (estrutural, para poder simular) ----------

export interface BleSubscription { remove(): void }
export interface BleCharacteristicLike { value: string | null }
export interface BleDeviceLike {
  id: string;
  name: string | null;
  localName?: string | null;
  rssi?: number | null;
  discoverAllServicesAndCharacteristics(): Promise<BleDeviceLike>;
  writeCharacteristicWithoutResponseForService(service: string, characteristic: string, base64: string): Promise<unknown>;
  monitorCharacteristicForService(
    service: string, characteristic: string,
    listener: (error: { message?: string } | null, characteristic: BleCharacteristicLike | null) => void,
  ): BleSubscription;
  onDisconnected(listener: (error: { message?: string } | null, device: BleDeviceLike) => void): BleSubscription;
  cancelConnection(): Promise<unknown>;
}
export interface BleManagerLike {
  startDeviceScan(
    uuids: string[] | null, options: { allowDuplicates?: boolean } | null,
    listener: (error: { message?: string } | null, device: BleDeviceLike | null) => void,
  ): void;
  stopDeviceScan(): void | Promise<void>;
  connectToDevice(id: string, options?: { timeout?: number }): Promise<BleDeviceLike>;
}

// ---------- interface comum a qualquer pulseira ----------

export interface BandDevice { id: string; name: string; rssi: number | null }

export interface HealthBandDriver {
  /** Procura pulseiras suportadas e chama `onFound` (uma vez por id). Termina no tempo dado ou em `stopScan()`. */
  scan(onFound: (d: BandDevice) => void, opts?: { timeoutMs?: number }): Promise<void>;
  stopScan(): void;
  connect(id: string): Promise<void>;
  readonly connected: boolean;
  battery(): Promise<Battery>;
  /** Passos por intervalo de 15 min dos últimos `days` dias que a pulseira guarda (padrão 3). */
  syncSteps(days?: number): Promise<DaySteps[]>;
  /** Frequência cardíaca do histórico (a cada ~5 min) do dia que começa em `dayStartUnix`. */
  heartHistory(dayStartUnix: number): Promise<HeartRateSample[]>;
  /** Estresse de hoje: 48 valores de 30 em 30 min (0 = sem leitura), ou [] se a pulseira não tem nada. */
  stressToday(): Promise<number[]>;
  /** Mede agora. Devolve bpm, ou null se não conseguiu a tempo (pulseira mal posicionada). */
  measureHeartRate(opts?: { timeoutMs?: number }): Promise<number | null>;
  /** Mede a pressão arterial (leva ~25 s). Devolve null se não conseguiu a tempo ou se o valor não é plausível. */
  measureBloodPressure(opts?: { timeoutMs?: number }): Promise<BloodPressure | null>;
  /** Mede a oxigenação (%). null se não conseguiu a tempo, se o valor não é plausível ou se a pulseira não mede. */
  measureSpo2?(opts?: { timeoutMs?: number }): Promise<number | null>;
  disconnect(): Promise<void>;
  onDisconnected(cb: () => void): () => void;
}

export class BandError extends Error {
  code: 'timeout' | 'not-connected' | 'ble' | 'protocol';
  constructor(code: 'timeout' | 'not-connected' | 'ble' | 'protocol', message: string) {
    super(message);
    this.name = 'BandError';
    this.code = code;
  }
}

/** A pulseira anuncia como `H59_xxxx`. */
export const isSupportedName = (name?: string | null) => !!name && /^H59_/i.test(name);

/** Endereço Bluetooth digitado (com ou sem separadores) no formato do Android, ou null se não for um. */
export function normalizeAddress(text: string): string | null {
  const hex = text.trim().replace(/[\s:.-]/g, '').toUpperCase();
  return /^[0-9A-F]{12}$/.test(hex) ? hex.match(/../g)!.join(':') : null;
}

interface Pending {
  opcode: number;
  frames: Uint8Array[];
  /** devolve true quando já recebeu tudo */
  isDone: (frame: Uint8Array, all: Uint8Array[]) => boolean;
  resolve: (f: Uint8Array[]) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  allowPartial: boolean;
}

export interface QcDriverOptions {
  commandTimeoutMs?: number;
  connectTimeoutMs?: number;
  now?: () => Date;
  /** Envia o pedido de estresse (`37`). Padrão: não, até ser confirmado na pulseira real (docs/pulseira-h59.md). */
  stressConfirmed?: boolean;
}

/** Virar `true` só depois de ler a pulseira real e os valores baterem com o app de referência. */
export const STRESS_CONFIRMED: boolean = false;

export class QcBandDriver implements HealthBandDriver {
  connected = false;
  /** Quadros descartados por tamanho/checksum errado (diagnóstico). */
  droppedFrames = 0;

  private device: BleDeviceLike | null = null;
  private subs: BleSubscription[] = [];
  private pending: Pending | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private seen = new Set<string>();
  private disconnectCbs = new Set<() => void>();
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private scanDone: (() => void) | null = null;
  private readonly commandTimeoutMs: number;
  private readonly connectTimeoutMs: number;
  private readonly now: () => Date;
  private readonly stressConfirmed: boolean;

  private ble: BleManagerLike;

  constructor(ble: BleManagerLike, opts: QcDriverOptions = {}) {
    this.ble = ble;
    this.commandTimeoutMs = opts.commandTimeoutMs ?? 5000;
    this.connectTimeoutMs = opts.connectTimeoutMs ?? 15000;
    this.now = opts.now ?? (() => new Date());
    this.stressConfirmed = opts.stressConfirmed ?? STRESS_CONFIRMED;
  }

  // ---------- busca ----------

  scan(onFound: (d: BandDevice) => void, opts: { timeoutMs?: number } = {}): Promise<void> {
    this.stopScan();
    this.seen.clear();
    return new Promise<void>((resolve, reject) => {
      this.scanDone = resolve;
      this.scanTimer = setTimeout(() => this.stopScan(), opts.timeoutMs ?? 10000);
      this.ble.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
        if (error) {
          this.stopScan();
          reject(new BandError('ble', error.message ?? 'falha na busca'));
          return;
        }
        if (!device) return;
        const name = device.name ?? device.localName ?? '';
        if (!isSupportedName(name) || this.seen.has(device.id)) return;
        this.seen.add(device.id);
        onFound({ id: device.id, name, rssi: device.rssi ?? null });
      });
    });
  }

  stopScan(): void {
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.scanTimer = null;
    try { void this.ble.stopDeviceScan(); } catch { /* sem busca ativa */ }
    const done = this.scanDone;
    this.scanDone = null;
    done?.();
  }

  // ---------- conexão ----------

  async connect(id: string): Promise<void> {
    this.stopScan();
    if (this.device) await this.disconnect();
    let dev: BleDeviceLike;
    try {
      dev = await this.ble.connectToDevice(id, { timeout: this.connectTimeoutMs });
      dev = await dev.discoverAllServicesAndCharacteristics();
    } catch (e) {
      throw new BandError('ble', (e as Error)?.message ?? 'não conectou');
    }
    this.device = dev;
    this.subs.push(dev.onDisconnected(() => this.handleDisconnected()));
    // monitorar já liga as notificações (escreve 0100 no descritor), como o app de referência faz nos dois canais
    this.subs.push(dev.monitorCharacteristicForService(QC_SERVICE_UUID, QC_NOTIFY_UUID, (err, ch) => {
      if (err || !ch?.value) return;
      this.onNotify(fromBase64(ch.value));
    }));
    try {
      this.subs.push(dev.monitorCharacteristicForService(QC_BIG_SERVICE_UUID, QC_BIG_NOTIFY_UUID, () => { /* sem uso ainda */ }));
    } catch { /* o canal de dados grandes é opcional */ }
    this.connected = true;
    // primeira coisa: acertar o relógio (confirmado no log). A resposta só serve de "ok".
    await this.request(cmdSetTime(this.now()), OP.SET_TIME, () => true, this.commandTimeoutMs);
  }

  async disconnect(): Promise<void> {
    const dev = this.device;
    this.failPending(new BandError('not-connected', 'desconectado'));
    this.cleanup();
    if (dev) {
      try { await dev.cancelConnection(); } catch { /* já desconectada */ }
    }
  }

  onDisconnected(cb: () => void): () => void {
    this.disconnectCbs.add(cb);
    return () => this.disconnectCbs.delete(cb);
  }

  private handleDisconnected() {
    const was = this.connected;
    this.failPending(new BandError('not-connected', 'a pulseira desconectou'));
    this.cleanup();
    if (was) this.disconnectCbs.forEach((cb) => cb());
  }

  private cleanup() {
    this.connected = false;
    this.device = null;
    for (const s of this.subs) { try { s.remove(); } catch { /* ignora */ } }
    this.subs = [];
  }

  // ---------- leituras ----------

  async battery(): Promise<Battery> {
    const [f] = await this.request(cmdBattery(), OP.BATTERY, () => true, this.commandTimeoutMs);
    return parseBattery(f);
  }

  async syncSteps(days = 3): Promise<DaySteps[]> {
    const all: StepsFrame[] = [];
    for (let d = 0; d < days; d++) {
      let total = 0;
      let got = 0;
      const frames = await this.request(cmdSteps(d), OP.STEPS, (f) => {
        const p = parseSteps(f);
        if (p.kind === 'empty') return true;
        if (p.kind === 'header') { total = p.totalPackets; return total === 0; }
        got++;
        return got >= (total || p.totalPackets);
      }, this.commandTimeoutMs, true);
      const parsed = frames.map((f) => parseSteps(f));
      if (parsed.every((p) => p.kind === 'empty')) break; // não há dias mais antigos
      all.push(...parsed);
    }
    return summarizeSteps(all);
  }

  async heartHistory(dayStartUnix: number): Promise<HeartRateSample[]> {
    let total = 0;
    let got = 0;
    const frames = await this.request(cmdHeartHistory(dayStartUnix), OP.HEART_HISTORY, (f) => {
      const p = parseHeartHistory(f);
      if (p.kind === 'empty') return true;
      if (p.kind === 'meta') { total = p.totalPackets; return false; }
      got++;
      return total > 0 && got >= total - 1;
    }, this.commandTimeoutMs, true);
    const parsed: HeartHistoryFrame[] = frames.map((f) => parseHeartHistory(f));
    return buildHeartSamples(parsed, dayStartUnix);
  }

  async stressToday(): Promise<number[]> {
    if (!this.stressConfirmed) return []; // só enviamos comandos confirmados
    let total = 0;
    const frames = await this.request(cmdStressHistory(), OP.STRESS_HISTORY, (f) => {
      const p = parseStressHistory(f);
      if (p.kind === 'empty') return true;
      if (p.kind === 'meta') { total = p.totalPackets; return false; }
      return total > 0 && p.index >= total - 1;
    }, this.commandTimeoutMs, true);
    return buildStressSlots(frames.map((f) => parseStressHistory(f)));
  }

  async measureHeartRate(opts: { timeoutMs?: number } = {}): Promise<number | null> {
    try {
      const frames = await this.request(cmdHeartRealtimeStart(), OP.HEART_REALTIME, (f) => {
        const p = parseHeartRealtime(f);
        if (p.type !== REALTIME.HEART) return false; // outro app pode estar medindo a pressão
        return p.error !== 0 || p.bpm > 0;
      }, opts.timeoutMs ?? 40000);
      const last = parseHeartRealtime(frames[frames.length - 1]);
      return last.error === 0 && last.bpm > 0 ? last.bpm : null;
    } catch (e) {
      if (e instanceof BandError && e.code === 'timeout') return null;
      throw e;
    }
  }

  async measureBloodPressure(opts: { timeoutMs?: number } = {}): Promise<BloodPressure | null> {
    const isBp = (f: Uint8Array) => f[1] === REALTIME.BLOOD_PRESSURE;
    try {
      const frames = await this.request(cmdBloodPressureStart(), OP.HEART_REALTIME, (f) => {
        if (!isBp(f)) return false; // quadro de outro tipo de medição: ignora
        const p = parseBloodPressure(f);
        return p.error !== 0 || (p.systolic > 0 && p.diastolic > 0);
      }, opts.timeoutMs ?? 60000);
      const last = parseBloodPressure(frames.filter(isBp).pop()!);
      if (last.error !== 0 || !isPlausibleBloodPressure(last.systolic, last.diastolic)) return null;
      return { systolic: last.systolic, diastolic: last.diastolic, heartRate: last.heartRate > 0 ? last.heartRate : null };
    } catch (e) {
      if (e instanceof BandError && e.code === 'timeout') return null;
      throw e;
    } finally {
      await this.writeOnly(cmdRealtimeStop(REALTIME.BLOOD_PRESSURE)); // o app de referência encerra a medição ao fim
    }
  }

  async measureSpo2(opts: { timeoutMs?: number } = {}): Promise<number | null> {
    const isSpo2 = (f: Uint8Array) => f[1] === REALTIME.SPO2;
    try {
      const frames = await this.request(cmdSpo2Start(), OP.HEART_REALTIME, (f) => {
        if (!isSpo2(f)) return false; // FC ou pressão de outro app: ignora
        const p = parseHeartRealtime(f);
        return p.error !== 0 || p.bpm > 0;
      }, opts.timeoutMs ?? 40000);
      const last = parseHeartRealtime(frames.filter(isSpo2).pop()!);
      return last.error === 0 && isPlausibleSpo2(last.bpm) ? last.bpm : null;
    } catch (e) {
      if (e instanceof BandError && e.code === 'timeout') return null;
      throw e;
    } finally {
      await this.writeOnly(cmdRealtimeStop(REALTIME.SPO2));
    }
  }

  /** Escreve sem esperar resposta (comando de encerramento); erros são ignorados. */
  private async writeOnly(frame: Uint8Array): Promise<void> {
    try {
      if (this.device && this.connected) await this.device.writeCharacteristicWithoutResponseForService(QC_SERVICE_UUID, QC_WRITE_UUID, toBase64(frame));
    } catch { /* pulseira já desconectou: nada a encerrar */ }
  }

  // ---------- fila de comandos (um por vez) ----------

  private request(
    frame: Uint8Array, opcode: number, isDone: Pending['isDone'], timeoutMs: number, allowPartial = false,
  ): Promise<Uint8Array[]> {
    const run = () => this.send(frame, opcode, isDone, timeoutMs, allowPartial);
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private send(frame: Uint8Array, opcode: number, isDone: Pending['isDone'], timeoutMs: number, allowPartial: boolean): Promise<Uint8Array[]> {
    const dev = this.device;
    if (!dev || !this.connected) return Promise.reject(new BandError('not-connected', 'pulseira não conectada'));
    return new Promise<Uint8Array[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        const p = this.pending;
        this.pending = null;
        if (p && p.allowPartial && p.frames.length > 0) resolve(p.frames);
        else reject(new BandError('timeout', `sem resposta ao comando ${opcode.toString(16)}`));
      }, timeoutMs);
      this.pending = { opcode, frames: [], isDone, resolve, reject, timer, allowPartial };
      dev.writeCharacteristicWithoutResponseForService(QC_SERVICE_UUID, QC_WRITE_UUID, toBase64(frame)).catch((e: Error) => {
        clearTimeout(timer);
        if (this.pending?.timer === timer) this.pending = null;
        reject(new BandError('ble', e?.message ?? 'falha ao escrever'));
      });
    });
  }

  private onNotify(bytes: Uint8Array) {
    if (!isValidFrame(bytes)) { this.droppedFrames++; return; }
    const p = this.pending;
    if (!p || bytes[0] !== p.opcode) return; // quadro espontâneo ou de outro comando
    p.frames.push(bytes);
    let done = false;
    try { done = p.isDone(bytes, p.frames); } catch { this.droppedFrames++; p.frames.pop(); return; }
    if (done) {
      clearTimeout(p.timer);
      this.pending = null;
      p.resolve(p.frames);
    }
  }

  private failPending(e: Error) {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.reject(e);
  }
}
