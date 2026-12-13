import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

// A pasta src/health/bands precisa ser copiável para outro app: nada de imports fora dela (só pacotes permitidos).
const root = new URL('../../src/band/device/', import.meta.url);
const ALLOWED = new Set(['react-native', 'react-native-ble-plx', 'node:test', 'node:assert/strict', 'node:fs', 'node:path']);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}

test('módulo de pulseiras não importa nada do app', () => {
  const base = root.pathname.replace(/^\/([A-Za-z]:)/, '$1');
  for (const file of walk(base)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        assert.ok(resolve(dirname(file), spec).startsWith(resolve(base)), `${file} importa ${spec}`);
        continue;
      }
      assert.ok(ALLOWED.has(spec), `${file} importa ${spec}`);
    }
  }
});
