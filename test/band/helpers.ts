import { readFileSync } from 'node:fs';
import { fromHex } from '../../src/band/device/qc/protocol';

/** Quadros RX reais (notify 6e400003) de uma sincronização da H59, sem MAC. */
export function fixtureFrames(): Uint8Array[] {
  const url = new URL('./fixtures/h59-notify.txt', import.meta.url);
  return readFileSync(url, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map(fromHex);
}
