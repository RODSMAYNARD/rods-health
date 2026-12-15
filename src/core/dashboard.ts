/**
 * Painel da tela Hoje = UMA lista (cartões e widgets juntos), na ordem em que aparecem. Lógica pura (sem React Native),
 * para os testes: `grid.tsx` só passa o catálogo.
 */
import type { DashItem, DayHealth, HomeLayout } from './types';

/** Prefixo dos cartões (Atividade, Prontidão...) dentro da lista do painel. */
export const CARD_PREFIX = 'card:';
/**
 * Ordem antiga da tela Hoje ('tiles' = onde ficava a grade de widgets).
 * Sem 'vitals' desde 2026-12-08 (decisão do Rod): repetia os números dos widgets; a faixa e o "vs média" foram para os
 * widgets e o "N/M na faixa" para o cabeçalho do dia. O cartão continua em Adicionar widget e em painéis já salvos.
 */
export const DEFAULT_CARDS = ['activity', 'readiness', 'insight', 'tiles', 'week', 'goals'];
/** Marca em `layout.order`: o painel salvo já é a lista única (cartões + widgets), mesmo que a pessoa tenha tirado todos os cartões. */
export const UNIFIED = '__unified';
/** Widgets do painel padrão (comentário completo em catalog.tsx, onde fica o catálogo). */
export const DEFAULT_DASH: { m: string; v: number }[] = [
  ['sleep', 2], ['stress', 2],
  ['heart', 2], ['hrv', 2],
  ['spo2', 2], ['load', 2],
  ['vo2', 2], ['bp', 2],
].map(([m, v]) => ({ m: m as string, v: v as number }));

/** Ordem salva primeiro (só ids que ainda existem), depois os ids novos na ordem padrão. */
export function applyOrder(defaults: string[], saved?: string[]): string[] {
  const known = (saved ?? []).filter((k, i, a) => defaults.includes(k) && a.indexOf(k) === i);
  return [...known, ...defaults.filter((k) => !known.includes(k))];
}

/**
 * O painel que a tela mostra. `known(m)` diz se a métrica ainda existe no catálogo; `defaults` é o painel padrão.
 * Quem ainda tem o formato antigo (ordem/ocultos dos cartões em `layout` e os widgets em `dash`) é convertido aqui,
 * sem perder o que já tinha arrumado.
 *
 * O que a pessoa salvou no Editar painel aparece como salvou: nada que o seletor oferece pode sumir depois do Pronto
 * (bug de 14/12: o 24 horas e a Nota do sono eram filtrados aqui e sumiam do painel). Esses dois só ficam fora do
 * painel PADRÃO; quem tinha painel antigo com eles já passou pela migração v5, que zerou os painéis salvos.
 */
export function dashboardOf(
  h0: { dash?: DashItem[]; days: DayHealth[]; layout: HomeLayout },
  known: (m: string) => boolean,
  defaults: { m: string; v: number }[],
): DashItem[] {
  // Métricas que saíram do catálogo (ex.: PAI, 2026-12-09) somem do painel salvo, sem deixar buraco
  const dash = h0.dash?.filter((w) => w.m.startsWith(CARD_PREFIX) || known(w.m));
  if (dash && (h0.layout.order.includes(UNIFIED) || dash.some((w) => w.m.startsWith(CARD_PREFIX)))) return dash;
  const base = baseDashboard({ ...h0, dash }, defaults);
  return dash ? base : withDay24(base);
}

/**
 * 24 horas pequeno no painel padrão, logo depois da grade de widgets e antes de "Esta semana vs a anterior"
 * (Rod, 14/12; no 1º pedido do mesmo dia ficava antes de Metas, posição dos painéis v6).
 */
export const DAY24_SMALL: DashItem = { id: 'd-day24', m: 'day24', v: 2 };
const WEEK = `${CARD_PREFIX}week`;
const GOALS = `${CARD_PREFIX}goals`;
/** Põe o 24 horas pequeno antes do cartão `before` (no fim, sem ele). Quem já tem um 24 horas fica como está. */
function placeDay24(list: DashItem[], before: string): DashItem[] {
  if (list.some((w) => w.m === 'day24')) return list;
  const i = list.findIndex((w) => w.m === before);
  return i < 0 ? [...list, DAY24_SMALL] : [...list.slice(0, i), DAY24_SMALL, ...list.slice(i)];
}
/** Põe o 24 horas pequeno antes de Esta semana (no fim, sem esse cartão). Quem já tem um 24 horas fica como está. */
export const withDay24 = (list: DashItem[]): DashItem[] => placeDay24(list, WEEK);

/** Painel padrão sem o 24 horas, sem nada salvo: a referência para saber se a pessoa mexeu no painel. */
const plainDefault = () => baseDashboard({ layout: { order: [], hidden: [], tileOrder: [], tileHidden: [] } }, DEFAULT_DASH);

/**
 * O painel salvo é o que o app salvou sozinho a partir de `ref` (na 1ª sincronização: o padrão, sem os widgets que
 * ainda não tinham dado)? Arrumado = moveu, trocou variação, adicionou ou tirou um cartão. Tirar só um widget padrão
 * não dá para separar do que o app tirou por falta de dado: conta como não arrumado.
 */
function untouched(dash: DashItem[], ref: DashItem[]): boolean {
  let j = 0;
  for (const w of dash) {
    while (j < ref.length && ref[j].id !== w.id) j++;
    if (j === ref.length || ref[j].v !== w.v || ref[j].m !== w.m) return false;
    j++;
  }
  return ref.filter((w) => w.m.startsWith(CARD_PREFIX)).every((c) => dash.some((w) => w.id === c.id));
}
/** Painel salvo na v5 (sem 24 horas) que a pessoa não arrumou. */
export const untouchedV5 = (dash: DashItem[]): boolean => untouched(dash, plainDefault());
/** Painel salvo na v6 (24 horas antes de Metas) que a pessoa não arrumou. Sem o 24 horas também conta: ela pode tê-lo tirado. */
export const untouchedV6 = (dash: DashItem[]): boolean => untouched(dash, placeDay24(plainDefault(), GOALS));
/** Painel padrão completo de hoje: os 8 widgets, os cartões e o 24 horas antes de Esta semana. */
export const fullDefault = (): DashItem[] => withDay24(plainDefault());
/** Painel salvo na v7 que a pessoa não arrumou (pode ter perdido widgets que o app escondia por falta de dado). */
export const untouchedV7 = (dash: DashItem[]): boolean => untouched(dash, fullDefault());
/**
 * v7 -> v8 (Rod, 15/12: todos os widgets ficam sempre visíveis, com ou sem dado): painel não arrumado volta ao padrão
 * completo. O 24 horas só volta se ainda estava lá (o app nunca o escondia: sem ele, foi a pessoa que tirou).
 */
export function restoreWidgets(dash: DashItem[]): DashItem[] {
  const keep24 = dash.some((w) => w.m === 'day24');
  return fullDefault().filter((w) => keep24 || w.m !== 'day24');
}
/** v6 -> v7: o 24 horas de um painel v6 não arrumado passa para antes de Esta semana; quem o tirou continua sem. */
export function moveDay24(dash: DashItem[]): DashItem[] {
  if (!dash.some((w) => w.id === DAY24_SMALL.id)) return dash;
  return withDay24(dash.filter((w) => w.id !== DAY24_SMALL.id));
}

/** Painel padrão (ou convertido do formato antigo), sem o 24 horas. */
function baseDashboard(h0: { dash?: DashItem[]; layout: HomeLayout }, defaults: { m: string; v: number }[]): DashItem[] {
  const dash = h0.dash;
  // Sem painel salvo: os indicadores da Hoje antiga seguem a ordem e os ocultos que a pessoa tinha (ids antigos -> métricas)
  const OLD: Record<string, string> = { avghr: 'heart', kcal: 'activeCal', move: 'activeCal', total: 'calories', fat: 'bodyfat', exercise: 'active' };
  const old = (ids?: string[]) => (ids ?? []).map((x) => OLD[x] ?? x);
  const hidden = old(h0.layout.tileHidden);
  const widgets = dash ?? (() => {
    const base = defaults.map((x) => ({ id: `d-${x.m}`, m: x.m, v: x.v })).filter((w) => !hidden.includes(w.m));
    return applyOrder(base.map((w) => w.m), old(h0.layout.tileOrder)).map((m) => base.find((w) => w.m === m)!).filter(Boolean);
  })();
  // Sinais vitais fora da tela Hoje (Rod, 2026-12-09), também para quem tinha na ordem antiga; continua em Adicionar widget
  return applyOrder(DEFAULT_CARDS, h0.layout.order.filter((id) => id !== 'vitals'))
    .filter((id) => id === 'tiles' || !h0.layout.hidden.includes(id))
    .flatMap((id) => (id === 'tiles' ? widgets : [{ id: `c-${id}`, m: `${CARD_PREFIX}${id}`, v: 1 }]));
}

/**
 * Painel em duas colunas sem buraco (Rod, 15/12): cada card médio, na ordem da lista, vai para a coluna mais curta
 * até ali (empate: esquerda). Enquanto falta a altura de algum card (primeiro desenho), alterna esquerda/direita.
 */
export function packColumns<T>(items: readonly T[], height: (x: T) => number | undefined, gap = 12): [T[], T[]] {
  const hs = items.map(height);
  if (hs.some((h) => h === undefined)) return [items.filter((_, k) => k % 2 === 0), items.filter((_, k) => k % 2 === 1)];
  const cols: [T[], T[]] = [[], []];
  const sum = [0, 0];
  items.forEach((x, k) => {
    const c = sum[1] < sum[0] ? 1 : 0;
    cols[c].push(x);
    if (hs[k]! > 0) sum[c] += hs[k]! + gap;
  });
  return cols;
}
