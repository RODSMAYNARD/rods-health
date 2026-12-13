import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A parte sem tela da pulseira roda na tarefa em segundo plano do Reps (o Android acorda só o JavaScript):
// não pode puxar tela, tema nem tradução (host.tsx, kit.tsx, screen.tsx).
test('pulseira sem tela não importa telas nem o host', () => {
  for (const f of ['index.ts', 'store.ts']) {
    const src = readFileSync(new URL(`../../src/band/${f}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/from\s*['"]([^'"]+)['"]/g)) {
      assert.ok(!/host|kit|screen|expo-router|react-native-svg/.test(m[1]), `${f} importa ${m[1]}`);
    }
  }
});

