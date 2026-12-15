/**
 * Regra ÚNICA de lacuna dos gráficos ao longo do dia (Rod, 15/12: "é importante ser verdadeiro").
 * Onde não há leitura a linha QUEBRA: nunca liga o ponto antes do buraco ao ponto depois, nunca inventa o meio.
 * E nada depois de agora: leitura com hora no futuro não é desenhada (às 14h27 não existe leitura das 14h40).
 *
 * Buraco que já quebra a linha, por tipo (intervalo normal de cada leitura):
 *  - FC: a pulseira mede a cada 5 min. Mais de 12 min = 2 leituras seguidas faltando (uma só falha não quebra).
 *  - SpO2, VFC, respiração e pressão: de hora em hora. Mais de 90 min = já faltou uma leitura.
 *  - Estresse: de 30 em 30 min. Mais de 45 min = já faltou uma leitura.
 */
const MIN = 60000;
export const GAP = { hr: 12 * MIN, spo2: 90 * MIN, hrv: 90 * MIN, resp: 90 * MIN, bp: 90 * MIN, stress: 45 * MIN } as const;
export type GapKind = keyof typeof GAP;

export type TimedPoint = { t: number; v: number };

/** Só o que já aconteceu (t <= agora), em ordem de hora. */
export function upToNow<P extends { t: number }>(points: readonly P[], now = Date.now()): P[] {
  return points.filter((p) => p.t <= now).sort((a, b) => a.t - b.t);
}

/** Trechos contínuos: intervalo maior que `gapMs` entre duas leituras vira buraco (novo trecho). */
export function runs<P extends { t: number }>(points: readonly P[], gapMs: number): P[][] {
  const out: P[][] = [];
  for (const p of points) {
    const cur = out[out.length - 1];
    if (cur && p.t - cur[cur.length - 1].t <= gapMs) cur.push(p);
    else out.push([p]);
  }
  return out;
}
