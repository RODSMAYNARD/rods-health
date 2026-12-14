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
