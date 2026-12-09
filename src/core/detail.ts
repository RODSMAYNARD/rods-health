/**
 * Faixa pessoal: o valor do dia contra a SUA média (± tol relativa, ou absoluta com `abs`).
 * Critério único do card da home, da linha de Sinais vitais e da tela de detalhe (SpO2, respiração, FC, VFC).
 */
export function usualRange(cur: number, base: number, tol: number, abs?: boolean): { ok: boolean; dir: 'above' | 'below' | null; lo: number; hi: number } {
  const dev = abs ? tol : base * tol;
  const ok = Math.abs(cur - base) <= dev;
  return { ok, dir: ok ? null : cur > base ? 'above' : 'below', lo: base - dev, hi: base + dev };
}

/** Média dos últimos `n` registros antes de `date` (precisa de `min` valores; com 1 ou 2 a "média" engana). */
export function priorBase<D extends { date: string }>(days: readonly D[], date: string, f: (d: D) => number | undefined, n = 14, min = 3): number | undefined {
  const xs = days.filter((d) => d.date < date).slice(-n).map(f).filter((v): v is number => typeof v === 'number' && isFinite(v));
  return xs.length >= min ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined;
}

/**
 * De que dia é o número grande da tela: o dia escolhido (o mesmo do gráfico "Ao longo do dia").
 * Só métrica medida de vez em quando (peso, VO₂ máx.) usa o último registro até o dia escolhido.
 */
export function headlineDay<D extends { date: string }>(days: readonly D[], ref: string, f: (d: D) => number | undefined, sparse: boolean): D | undefined {
  const ok = (d: D) => { const v = f(d); return typeof v === 'number' && isFinite(v); };
  if (!sparse) { const d = days.find((x) => x.date === ref); return d && ok(d) ? d : undefined; }
  for (let i = days.length - 1; i >= 0; i--) if (days[i].date <= ref && ok(days[i])) return days[i];
  return undefined;
}
