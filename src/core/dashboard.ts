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

/** 24 horas pequeno no painel padrão, logo antes do card Metas (Rod, 14/12). */
export const DAY24_SMALL: DashItem = { id: 'd-day24', m: 'day24', v: 2 };
const GOALS = `${CARD_PREFIX}goals`;
/** Põe o 24 horas pequeno antes de Metas (no fim, sem Metas). Quem já tem um 24 horas fica como está. */
export function withDay24(list: DashItem[]): DashItem[] {
  if (list.some((w) => w.m === 'day24')) return list;
  const i = list.findIndex((w) => w.m === GOALS);
  return i < 0 ? [...list, DAY24_SMALL] : [...list.slice(0, i), DAY24_SMALL, ...list.slice(i)];
}

/**
 * Painel salvo na v5 que a pessoa NÃO arrumou: o que o app salvou sozinho na 1ª sincronização (o padrão v5, sem os
 * widgets que ainda não tinham dado). Arrumado = moveu, trocou variação, adicionou ou tirou um cartão. Tirar só um
 * widget padrão não dá para separar do que o app tirou por falta de dado: conta como não arrumado.
 */
export function untouchedV5(dash: DashItem[]): boolean {
  const ref = baseDashboard({ layout: { order: [], hidden: [], tileOrder: [], tileHidden: [] } }, DEFAULT_DASH);
  let j = 0;
  for (const w of dash) {
    while (j < ref.length && ref[j].id !== w.id) j++;
    if (j === ref.length || ref[j].v !== w.v || ref[j].m !== w.m) return false;
    j++;
  }
  return ref.filter((w) => w.m.startsWith(CARD_PREFIX)).every((c) => dash.some((w) => w.id === c.id));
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
