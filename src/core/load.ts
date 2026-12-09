/**
 * Carga de treino a partir dos treinos do app (séries de trabalho, sem aquecimento).
 * Aguda = séries dos últimos 7 dias; crônica = média semanal das 4 semanas antes delas.
 * Proporção < 0,8 = abaixo do seu normal; 0,8–1,3 = faixa produtiva; > 1,3 = acima do seguro (salto de carga).
 * Indicador nosso, simples e explicado na tela; não é diagnóstico.
 */
export type Session = { at: number; title: string; sets: number; volumeKg?: number; durationMin?: number };
export type LoadState = 'base' | 'low' | 'ok' | 'high';
export type Load = { acute: number; chronic: number | null; ratio: number | null; state: LoadState; weeks: { end: number; sets: number }[]; recent: Session[] };

const DAY = 86400000, WEEK = 7 * DAY;
export const LOAD_LOW = 0.8, LOAD_HIGH = 1.3;

const setsIn = (ss: readonly Session[], from: number, to: number) => ss.reduce((t, s) => (s.at > from && s.at <= to ? t + s.sets : t), 0);

export function trainingLoad(sessions: readonly Session[], now: number, nWeeks = 12): Load {
  const ss = [...sessions].sort((a, b) => a.at - b.at);
  const acute = setsIn(ss, now - WEEK, now);
  const prior = [1, 2, 3, 4].map((k) => setsIn(ss, now - (k + 1) * WEEK, now - k * WEEK));
  const first = ss[0]?.at;
  // Base: precisa de ao menos 2 semanas de histórico antes desta para comparar
  const enough = first != null && first <= now - 3 * WEEK;
  // Só semanas CHEIAS de histórico: a semana do 1º treino quase sempre está pela metade e baixaria a média
  const span = enough ? Math.min(4, Math.max(2, Math.floor((now - WEEK - first!) / WEEK))) : 0;
  const chronic = enough ? prior.slice(0, span).reduce((a, b) => a + b, 0) / span : null;
  const ratio = chronic ? acute / chronic : null;
  // Com histórico, mas 4 semanas paradas (crônica 0): não é usuário novo. Voltar treinando = salto; sem treino = abaixo do normal
  const state: LoadState = ratio == null ? (chronic === 0 ? (acute > 0 ? 'high' : 'low') : 'base') : ratio < LOAD_LOW ? 'low' : ratio > LOAD_HIGH ? 'high' : 'ok';
  const weeks = Array.from({ length: nWeeks }, (_, i) => { const end = now - (nWeeks - 1 - i) * WEEK; return { end, sets: setsIn(ss, end - WEEK, end) }; });
  return { acute, chronic, ratio, state, weeks, recent: ss.filter((s) => s.at > now - WEEK && s.at <= now).reverse() };
}

/** Decisão do dia cruzando prontidão (0-100) e carga. */
export function trainAdvice(readiness: number | null | undefined, state: LoadState): 'push' | 'normal' | 'easy' {
  if (state === 'high' || (readiness != null && readiness < 50)) return 'easy';
  if (readiness != null && readiness >= 75 && state !== 'base') return 'push';
  return 'normal';
}

/** Decisão do dia só quando há nota de prontidão (sem ela, a tela diz "dados insuficientes" em vez de inventar um conselho). */
export const dayAdvice = (readiness: number | null | undefined, state: LoadState) => (readiness == null ? null : trainAdvice(readiness, state));

/** Rótulo único da decisão do dia (o mesmo da prontidão): usado no cartão de cima, no card da grade e nas telas. */
export const ADVICE_LABEL = { push: 'Ready to push', normal: 'Train normally', easy: 'Take it easy' } as const;

/**
 * Treinos de exemplo (modo MOCK): segunda, quarta e sexta, ~16–24 séries.
 * Presos ao CALENDÁRIO (10 h de cada dia, séries pelo número do dia): qualquer tela que gere o exemplo,
 * a qualquer hora, vê os mesmos treinos. A semana varia um pouco, sem saltos acima do seguro.
 */
export function sampleSessions(now: number): Session[] {
  const out: Session[] = [];
  const titles = ['Upper body', 'Lower body', 'Push', 'Pull'];
  const base = new Date(now); base.setHours(0, 0, 0, 0);
  for (let d = 84; d >= 0; d--) {
    const day = new Date(base); day.setDate(base.getDate() - d); day.setHours(10, 0, 0, 0);
    if (![1, 3, 5].includes(day.getDay())) continue;
    const n = Math.round(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / DAY); // nº do dia, igual em qualquer fuso
    out.push({ at: day.getTime(), title: titles[n % 4], sets: 16 + ((n * 5) % 7) + (Math.floor(n / 7) % 3), durationMin: 55 });
  }
  return out;
}
