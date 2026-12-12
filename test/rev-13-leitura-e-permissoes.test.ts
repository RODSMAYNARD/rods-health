import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * Auditoria de 12/12/2026 (ProteinWay docs/auditoria/saude-integracao.md). O health.ts usa módulos nativos e não roda no
 * Node, então estas travas leem o código:
 * - B2: no iPhone a consulta de amostras sai em ordem crescente (o padrão do HealthKit é a mais nova primeiro, e o
 *   peso/gordura/VO2 do dia pegam a ÚLTIMA da lista);
 * - A2: a permissão de gravar treino só é pedida quando o app grava treinos (`writesWorkouts`);
 * - B3: SDK_UNAVAILABLE do Health Connect é "aparelho sem suporte", não "instalar".
 */
const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'health.ts'), 'utf8');
const body = (name: string) => { const i = src.indexOf(name); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('\n}\n', i)); };

test('iPhone: amostras do dia em ordem crescente (o último valor do dia é a medida mais recente)', () => {
  const samples = body('const samples = (group');
  assert.match(samples, /queryQuantitySamples\(id, \{[^}]*ascending: true/);
});

test('permissão de gravar treino depende de writesWorkouts (Android e iPhone)', () => {
  assert.match(body('async function hcConnect'), /WRITES_WORKOUTS \? \[\{ accessType: 'write'/);
  assert.match(body('async function hkConnect'), /toShare: \(WRITES_WORKOUTS \?/);
  assert.match(body('export async function saveWorkout'), /!WRITES_WORKOUTS/);
});

test('Health Connect indisponível no aparelho não vira "instalar"', () => {
  assert.match(body('async function hcStatus'), /SDK_UNAVAILABLE\) return 'unsupported'/);
});
