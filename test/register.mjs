// `node --test` importa os .ts do núcleo sem extensão (Node 22.18+/24 remove os tipos sozinho).
// Fuso fixo com horário de verão: definido aqui porque `TZ=... node` não funciona no Windows.
import { register } from 'node:module';
process.env.TZ = 'America/New_York';
register('./resolve-ts.mjs', import.meta.url);
