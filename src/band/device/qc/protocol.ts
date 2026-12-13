/**
 * Protocolo "QC Wireless" (pulseira genérica H59_9302, mesma família do app QWatch PRO).
 * Decifrado do log HCI do próprio aparelho do dono (04/12/2026). Implementação própria, sem código de terceiros.
 *
 * Quadro de comando/resposta: 16 bytes = [opcode][14 bytes de dados][checksum],
 * checksum = soma dos 15 primeiros bytes mod 256. A resposta repete o opcode.
 */

export const QC_SERVICE_UUID = '6e40fff0-b5a3-f393-e0a9-e50e24dcca9e';
export const QC_WRITE_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const QC_NOTIFY_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

/** Serviço de dados grandes (sono e históricos longos). Ainda NÃO usado: formato por mapear. */
export const QC_BIG_SERVICE_UUID = 'de5bf728-d711-4e47-af26-65e3012a5dc7';
export const QC_BIG_WRITE_UUID = 'de5bf72a-d711-4e47-af26-65e3012a5dc7';
export const QC_BIG_NOTIFY_UUID = 'de5bf729-d711-4e47-af26-65e3012a5dc7';

export const FRAME_LEN = 16;

/** Opcodes CONFIRMADOS no log (valor bate com o app de referência). */
export const OP = {
  SET_TIME: 0x01,
  BATTERY: 0x03,
  HEART_HISTORY: 0x15,
  STEPS: 0x43,
  HEART_REALTIME: 0x69,
  /** `6a <tipo>` encerra uma medição em tempo real (visto no log do app de referência com tipo 05). */
  REALTIME_STOP: 0x6a,
  /** Estresse do dia, de 30 em 30 min. Respostas vistas no log; o pedido é o mesmo da fonte pública do Gadgetbridge. */
  STRESS_HISTORY: 0x37,
} as const;

/**
 * Tipos de medição em tempo real do comando 0x69. 0x01 = FC e 0x05 = pressão arterial (confirmados no log).
 * 0x03 = oxigenação (SpO2): NÃO confirmado na H59; é o tipo que o Gadgetbridge usa nas pulseiras e anéis do mesmo fabricante.
 */
export const REALTIME = { HEART: 0x01, SPO2: 0x03, BLOOD_PRESSURE: 0x05 } as const;

export function checksum(bytes: ArrayLike<number>, length = FRAME_LEN - 1): number {
  let sum = 0;
  for (let i = 0; i < length; i++) sum = (sum + bytes[i]) & 0xff;
  return sum;
}

/** Monta um quadro de 16 bytes. `data` tem no máximo 14 bytes; o resto é zero. */
export function buildFrame(opcode: number, data: ArrayLike<number> = []): Uint8Array {
  if (opcode < 0 || opcode > 0xff) throw new Error('opcode inválido');
  if (data.length > FRAME_LEN - 2) throw new Error('dados grandes demais (máx. 14 bytes)');
  const f = new Uint8Array(FRAME_LEN);
  f[0] = opcode;
  for (let i = 0; i < data.length; i++) f[1 + i] = data[i] & 0xff;
  f[FRAME_LEN - 1] = checksum(f);
  return f;
}

export function isValidFrame(frame: ArrayLike<number>): boolean {
  return frame.length === FRAME_LEN && checksum(frame) === frame[FRAME_LEN - 1];
}

/** Valida e devolve o quadro; lança erro se o tamanho ou o checksum não fecharem. */
export function assertFrame(frame: ArrayLike<number>): Uint8Array {
  if (frame.length !== FRAME_LEN) throw new Error(`quadro com ${frame.length} bytes (esperado ${FRAME_LEN})`);
  if (checksum(frame) !== frame[FRAME_LEN - 1]) throw new Error('checksum inválido');
  return Uint8Array.from(frame as ArrayLike<number>);
}

// ---------- hex / base64 (o react-native-ble-plx fala base64) ----------

export function toHex(b: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += (b[i] & 0xff).toString(16).padStart(2, '0');
  return s;
}

export function fromHex(h: string): Uint8Array {
  const c = h.replace(/\s+/g, '');
  if (c.length % 2 !== 0 || /[^0-9a-fA-F]/.test(c)) throw new Error('hex inválido');
  const out = new Uint8Array(c.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(c.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(b: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((i + 1 < b.length ? b[i + 1] : 0) << 8) | (i + 2 < b.length ? b[i + 2] : 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < b.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < b.length ? B64[n & 63] : '=';
  }
  return out;
}

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '');
  const out: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error('base64 inválido');
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

// ---------- BCD ----------

export const toBcd = (n: number): number => (Math.floor(n / 10) << 4) | n % 10;
export const fromBcd = (b: number): number => (b >> 4) * 10 + (b & 0x0f);

// ---------- construtores dos comandos CONFIRMADOS ----------

/** `01 AA MM DD hh mm ss` (BCD, hora local). Confirmado: igual ao enviado pelo app de referência. */
export function cmdSetTime(d: Date): Uint8Array {
  return buildFrame(OP.SET_TIME, [
    toBcd(d.getFullYear() % 100), toBcd(d.getMonth() + 1), toBcd(d.getDate()),
    toBcd(d.getHours()), toBcd(d.getMinutes()), toBcd(d.getSeconds()),
  ]);
}

/** `03 00…` pede a bateria. */
export const cmdBattery = (): Uint8Array => buildFrame(OP.BATTERY);

/** `43 <dia> 0f 00 5f 01` pede os passos de um dia (0 = o dia mais recente que a pulseira tem, 1 = anterior…). Igual ao log. */
export const cmdSteps = (dayOffset = 0): Uint8Array => buildFrame(OP.STEPS, [dayOffset, 0x0f, 0x00, 0x5f, 0x01]);

/** `15 <timestamp LE 4 bytes>` pede o histórico de FC do dia que começa em `dayStartUnix` (segundos). Igual ao log. */
export function cmdHeartHistory(dayStartUnix: number): Uint8Array {
  const t = Math.floor(dayStartUnix) >>> 0;
  return buildFrame(OP.HEART_HISTORY, [t & 0xff, (t >>> 8) & 0xff, (t >>> 16) & 0xff, (t >>> 24) & 0xff]);
}

/**
 * `69 05 25 00…` inicia a medição de pressão arterial (igual ao log do app de referência).
 * O byte `0x25` (37) foi enviado nas duas medições; não sei o que significa (talvez um parâmetro do usuário, como a idade),
 * por isso ele é um argumento com o valor do log como padrão.
 */
export const cmdBloodPressureStart = (param = 0x25): Uint8Array => buildFrame(OP.HEART_REALTIME, [REALTIME.BLOOD_PRESSURE, param]);

/** `6a <tipo> 00…` encerra a medição em tempo real (o app de referência envia `6a 05` ao fim da pressão). */
export const cmdRealtimeStop = (type: number): Uint8Array => buildFrame(OP.REALTIME_STOP, [type]);

/** `37 00…` pede o estresse de hoje. Só lê: não há comando de confirmação nem apaga nada. */
export const cmdStressHistory = (): Uint8Array => buildFrame(OP.STRESS_HISTORY);

/** `69 03 00…` inicia a medição de oxigenação (não confirmado na H59; ver REALTIME). */
export const cmdSpo2Start = (): Uint8Array => buildFrame(OP.HEART_REALTIME, [REALTIME.SPO2]);

/** `69 01 00…` inicia a medição de frequência cardíaca em tempo real. Igual ao log. */
export const cmdHeartRealtimeStart = (): Uint8Array => buildFrame(OP.HEART_REALTIME, [0x01]);
