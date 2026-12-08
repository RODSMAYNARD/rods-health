/** Horário LOCAL (America/New_York nos testes) em ms. */
export const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
export const iso = (ms: number) => new Date(ms).toISOString();

export function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

/** AsyncStorage de mentira. `gate` segura a leitura até ser resolvido. */
export function memoryKV(init: Record<string, string> = {}, opts: { gate?: Promise<unknown>; failGet?: boolean } = {}) {
  const data = new Map(Object.entries(init));
  const writes: string[] = [];
  return {
    data, writes,
    async getItem(k: string) { await opts.gate; if (opts.failGet) throw new Error('disco'); return data.get(k) ?? null; },
    async setItem(k: string, v: string) { writes.push(v); data.set(k, v); },
  };
}
