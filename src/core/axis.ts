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
