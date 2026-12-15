/**
 * Quando um widget aparece na home (fora da edição). Rod, 15/12: card sem dado no dia NÃO some (parece erro); fica com
 * "–" e "Sem dados" se a métrica já teve leitura ALGUMA vez. Métrica que nunca teve dado fica só em "Adicionar widget".
 */

/** Dias a olhar, do mais novo ao mais velho e sem repetir: o escolhido, os do Health e os de leituras fora dele (estresse, pressão). */
export function datesToCheck(days: string[], extra: string[], sel: string): string[] {
  return [...new Set([sel, ...days, ...extra])].sort((a, b) => b.localeCompare(a));
}

/** A métrica teve leitura em algum desses dias? */
export const seenOnSomeDay = (dates: string[], hasOn: (date: string) => boolean): boolean => dates.some(hasOn);
