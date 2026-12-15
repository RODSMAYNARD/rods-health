/**
 * Escala "redonda" dos gráficos do período (passo 1, 2 ou 5 × 10ⁿ): serve de SpO2 a passos e calorias.
 * Barras começam em 0, então o passo sai do maior valor (não da diferença entre o menor e o maior):
 * semanas parecidas (57 a 60 séries) davam passo 1 e 60 linhas de grade sobrepostas.
 */
export function niceScale(mn: number, mx: number, o: { bar?: boolean }): { lo: number; hi: number; step: number; ticks: number[] } {
  const raw = Math.max(1, (o.bar ? Math.max(0, mx) : mx - mn) / 4);
  const p10 = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((k) => k * p10 >= raw) ?? 10) * p10;
  const lo = o.bar ? 0 : Math.floor((mn - step * 0.5) / step) * step;
  const hi = Math.ceil((mx + step * 0.5) / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(3));
  return { lo, hi, step, ticks };
}

/** Escala fixa que abre para caber o que foi medido (ex.: uma queda de SpO2 para 80% não some abaixo de 85). Folga de 2. */
export function fitDomain(values: readonly number[], [lo, hi]: [number, number]): [number, number] {
  if (!values.length) return [lo, hi];
  return [Math.min(lo, Math.floor(Math.min(...values)) - 2), Math.max(hi, Math.ceil(Math.max(...values)) + 2)];
}

export type Axis = { lo: number; hi: number; ticks: number[] };

const ticksFrom = (lo: number, hi: number, step: number) => { const t: number[] = []; for (let v = lo; v <= hi; v += step) t.push(v); return t; };

/** Eixo das curvas do dia: segue as leituras, com folga de 5 (Rod, 15/12: "o eixo não pode ser fixo"). */
export function dayAxis(values: readonly number[]): Axis {
  if (!values.length) return { lo: 0, hi: 1, ticks: [] };
  const mn = Math.min(...values), mx = Math.max(...values);
  const step = mx - mn > 60 ? 20 : 10;
  const lo = Math.floor((mn - 5) / step) * step, hi = Math.ceil((mx + 5) / step) * step;
  return { lo, hi, ticks: ticksFrom(lo, hi, step) };
}

/** Eixo de percentual com teto físico em 100 (SpO2): o piso desce até a menor leitura, mostrando ao menos 10 pontos. */
export function pctAxis(values: readonly number[]): Axis {
  if (!values.length) return { lo: 0, hi: 1, ticks: [] };
  const lo = Math.min(90, Math.floor((Math.min(...values) - 2) / 5) * 5), hi = 100;
  return { lo, hi, ticks: ticksFrom(lo, hi, hi - lo > 20 ? 10 : 5) };
}

/**
 * Regra ÚNICA dos rótulos de hora no eixo X dos gráficos de série (Rod, 15/12: "21:2200:00" no gráfico 24 horas).
 * Cada rótulo é uma caixa de `labelW` px centrada na marca e presa dentro do gráfico. O primeiro e o último
 * (início e fim do trecho) sempre aparecem; uma marca do meio só entra se não encostar no rótulo antes dela
 * nem no último, com `minGap` px de folga. Nunca dois rótulos sobrepostos.
 */
export function axisLabels(ticks: readonly number[], X: (t: number) => number, w: number, labelW: number, minGap = 6): { t: number; left: number }[] {
  const at = (t: number) => ({ t, left: Math.max(0, Math.min(w - labelW, X(t) - labelW / 2)) });
  if (ticks.length < 2) return ticks.map(at);
  const first = at(ticks[0]), last = at(ticks[ticks.length - 1]);
  const out = [first];
  for (const t of ticks.slice(1, -1)) {
    const l = at(t);
    if (l.left >= out[out.length - 1].left + labelW + minGap && l.left + labelW + minGap <= last.left) out.push(l);
  }
  if (last.left >= out[out.length - 1].left + labelW + minGap) out.push(last);
  return out;
}
