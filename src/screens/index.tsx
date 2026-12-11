/**
 * Saúde > Hoje: painel do dia como nos apps de relógio (Apple Fitness, Fitbit, Garmin, Oura, Whoop, Bevel, Ultrahuman):
 * semana em mini-anéis, prontidão, anéis de atividade, resumo do dia em frases (regras simples, sem IA), checagem dos sinais vitais,
 * grade de widgets que a pessoa monta (`grid.tsx`), semana contra a anterior e metas. Dados só no aparelho (`lib/health.ts`); sem dado = "–", nunca 0 inventado.
 */
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { cardOf, CARDS, METRIC, sampleBp, settingsOf, type Ctx, type WItem } from '../catalog';
import { DashboardMenu, DashboardSettings, WidgetActions, WidgetConfig } from '../editor';
import { DashWidget, dashboardOf, hasMetricData, isFullWidget, newWidgetId, UNIFIED, WidgetPicker, type Pick } from '../grid';
import { ActivityPanel, Delta, fmtNum, HCard, HealthNotice, HTitle, LegendRow, MC, Ring, VitalRanges, WeekRings, type IconName } from '../kit';
import { Text } from '../host';
import { DateScroller, DayHeader, weekdayShort } from '../host';
import { Btn, Dialog, Header, IconButton, Screen, Sheet, TextLink } from '../host';
import { toDisplayDist, toDisplayWeight } from '../host';
import { dayKey, fmtSleep, PROVIDER_NAME, readiness, resetLayout, setDash, setGoals, setLayout, setSample, setSelDay, sleepScore, sync, todayKey, useHealth, vsBaseline, type DashItem, type DayHealth, type Goals } from '../health';
import { locale, tr } from '../host';
import { readBloodPressure, routes, useHealthProfile, useTrainingSessions, type BpReading } from '../host';
import { ADVICE_LABEL, sampleSessions, trainAdvice, trainingLoad } from '../core/load';
import { useStress } from '../stressData';
import { EditItem, moveKey, useSortable } from '../customize';
import { colors, radius } from '../host';

type Num = (d: DayHealth) => number | undefined;
/** Frase do resumo do dia: `text` = chave do dicionário (frase inteira, sem o ponto); `a` (negrito) e `b` = números, fora da chave. */
type Fact = { id: string; text: string; tone: -1 | 0 | 1; w: number; a?: string; b?: string };

/** Números sempre no formato do idioma (11.733 passos e 81,2 kg em português). */
const n0 = (v: number) => fmtNum(v);
const n1 = (v: number) => fmtNum(v, 1);
const sleepTxt = (m: number) => fmtSleep(Math.round(m));
/** Sinal na frente (+12% / −4 bpm), com o menos tipográfico. */
const signed = (v: number, body: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${body}`;
const shortDate = (k: string) => (k === todayKey() ? tr('Today') : new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }));
const hourNow = () => new Date().getHours();
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);
const total = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) : undefined);
const num = (x: unknown): x is number => typeof x === 'number' && isFinite(x);
/** Cor da prontidão (lida na hora: o tema troca a paleta). */
const scoreColor = (s: number) => (s >= 75 ? colors.success : s >= 50 ? colors.warn : colors.danger);

/** Metas editáveis (passo do +/-, limites) e onde está o valor do dia. */
const GOALS: { key: keyof Goals; label: string; sub: string; icon: IconName; color: string; step: number; min: number; max: number; fmt: (v: number) => string; unit?: string; get: Num; dist?: boolean }[] = [
  { key: 'steps', label: 'Steps', sub: 'Per day', icon: 'footsteps', color: MC.steps, step: 500, min: 500, max: 50000, fmt: n0, get: (d) => d.steps },
  { key: 'moveKcal', label: 'Move', sub: 'Active calories per day', icon: 'flame', color: MC.move, step: 50, min: 50, max: 5000, fmt: n0, unit: 'kcal', get: (d) => d.activeKcal },
  { key: 'exerciseMin', label: 'Exercise', sub: 'Minutes per day', icon: 'stopwatch', color: MC.exercise, step: 5, min: 5, max: 600, fmt: n0, unit: 'min', get: (d) => d.exerciseMin },
  { key: 'sleepMin', label: 'Sleep', sub: 'Per night', icon: 'moon', color: MC.sleep, step: 15, min: 240, max: 720, fmt: sleepTxt, get: (d) => d.sleepMin },
  { key: 'floors', label: 'Floors', sub: 'Per day', icon: 'trending-up', color: MC.floors, step: 1, min: 1, max: 200, fmt: n0, get: (d) => d.floors },
  // Guardada em metros; aparece em km ou mi (`goalView`) e anda de 0,5 em 0,5 na unidade da pessoa
  { key: 'distanceM', label: 'Distance', sub: 'Per day', icon: 'navigate', color: MC.distanceGoal, step: 500, min: 500, max: 100000, fmt: n1, get: (d) => d.distanceM, dist: true },
];
/** Metros por unidade de distância mostrada. */
const M_PER = { km: 1000, mi: 1609.344 } as const;
const withUnit = (txt: string, unit?: string) => (unit ? `${txt} ${unit}` : txt);

/**
 * Sinais vitais do dia contra a média dos 14 dias anteriores (como a checagem de Corpo e sinais vitais e o Ultrahuman).
 * Faixa = média ± `tol` (fração da média; com `abs`, em pontos: SpO2).
 */
const HRV_TOL = 0.2;
const VITALS: { id: string; label: string; unit: string; f: Num; tol: number; abs?: boolean }[] = [
  { id: 'rhr', label: 'Resting HR', unit: 'bpm', f: (d) => d.restingHr, tol: 0.1 },
  { id: 'hrv', label: 'HRV', unit: 'ms', f: (d) => d.hrv, tol: HRV_TOL },
  { id: 'spo2', label: 'Blood oxygen', unit: '%', f: (d) => d.spo2, tol: 2, abs: true },
  { id: 'resp', label: 'Breathing', unit: '/min', f: (d) => d.respRate, tol: 0.1 },
];
/** Mínimo de medidas nos 14 dias anteriores para comparar (com 1 ou 2 a "média" engana). */
const MIN_BASE = 3;

/** Sugestão de treino de hoje conforme o rótulo da prontidão (`readiness` em lib/health). */
const TIPS: Record<string, { text: string; icon: IconName }> = {
  'Ready to push': { text: 'Good day for a heavy session.', icon: 'barbell' },
  'Train normally': { text: 'Train as planned at a moderate effort.', icon: 'barbell-outline' },
  'Take it easy': { text: 'Prefer mobility or a light session today.', icon: 'walk' },
};

function StepBtn({ icon, onPress, disabled, testID }: { icon: IconName; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} testID={testID} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

/** Linha de um fator da prontidão (peso na nota, valor do dia e média de 14 dias). */
function Factor({ color, label, weight, value, base }: { color: string; label: string; weight: string; value: string; base?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>{label}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{weight} {tr('of the score')}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value}</Text>
        {!!base && <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{base}</Text>}
      </View>
    </View>
  );
}

/** Uma frase do resumo: a frase vem do dicionário inteira e os números entram à parte, entre parênteses ("6h 10m de 8h 00m"). */
function FactText({ f, first }: { f: Fact; first: boolean }) {
  return (
    <Text>
      {first ? '' : ' '}
      {f.text}
      {f.a != null ? ' (' : ''}
      {f.a != null ? <Text style={{ fontWeight: '700' }}>{f.a}</Text> : null}
      {f.b != null ? ` ${tr('of')} ` : ''}
      {f.b ?? ''}
      {f.a != null ? ')' : ''}
      .
    </Text>
  );
}

export default function HealthHome() {
  const h = useHealth();
  const { profile } = useHealthProfile();
  const units = profile.units;
  /** Formato e unidade da meta (a distância segue km/mi do perfil). */
  const goalView = (x: (typeof GOALS)[number]) => (x.dist ? { fmt: (m: number) => n1(toDisplayDist(m, units)), unit: units.distance as string } : { fmt: x.fmt, unit: x.unit });
  const g = h.goals;
  const sel = h.selDate;
  const setSel = setSelDay;
  const { width: winW } = useWindowDimensions(); // faixa de dias = largura da tela menos o padding de 16 de cada lado
  const [info, setInfo] = useState(false);
  const [editing, setEditing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [allFacts, setAllFacts] = useState(false); // toque no Resumo: todas as checagens, não só as 2 principais
  // Editar o painel: as mudanças vão para um rascunho; Done salva, Discard Changes volta ao que estava.
  const [draft, setDraft] = useState<DashItem[] | null>(null);
  const arranging = draft != null;
  const sort = useSortable((k, to) => setDraft((d) => (d ? moveKey(d.map((w) => w.id), k, to).map((id) => d.find((w) => w.id === id)!) : d)));
  // Cards médios (meia largura): altura natural de cada um, medida antes de esticar. A dupla lado a lado usa a
  // MESMA altura, arredondada para cima num de 3 tamanhos padrão (Rod, 2026-12-09: altura única para todos ficou ruim).
  const [natH, setNatH] = useState<Record<string, number>>({});
  const [pick, setPick] = useState<Pick | null>(null); // "Add widget" ou trocar a variação
  const [menu, setMenu] = useState(false);
  const [dashSettings, setDashSettings] = useState(false);
  const [acting, setActing] = useState<string | null>(null); // item com a folha do pincel aberta
  const [config, setConfig] = useState<string | null>(null); // item na tela Configuration
  const [ask, setAsk] = useState<'discard' | 'reset' | null>(null);
  /** O que fazer depois de confirmar "Descartar" (ex.: abrir a conexão do relógio). */
  const afterDiscard = useRef<(() => void) | null>(null);
  // Pressão arterial vem do app (pulseira); relê ao abrir e ao sair da edição
  const [bp, setBp] = useState<BpReading[]>([]);
  const sampleBpMemo = useMemo(() => sampleBp(), []);
  const realSessions = useTrainingSessions();
  const sampleSessionsMemo = useMemo(() => sampleSessions(Date.now()), []);
  const sessionsFor = h.isSample ? sampleSessionsMemo : realSessions; // MOCK = só exemplo
  const stress = useStress(h.isSample);
  useEffect(() => { let on = true; readBloodPressure().then((r) => { if (on) setBp(r); }); return () => { on = false; }; }, [arranging]);
  const saved = dashboardOf(h);
  // Painel decidido UMA vez (Rod, 2026-12-10): depois da 1ª sincronização com dado real, o que apareceu fica salvo.
  // Dado novo que chegar depois não entra sozinho (os cards não mudam de lugar); a pessoa adiciona em Adicionar widget.
  // Espera 8 s para o estresse da pulseira e a pressão chegarem. Exemplo (MOCK) nunca grava.
  const firstList = useRef<WItem[] | null>(null);
  // Painel novo (essencial; v5 = estresse ao lado do sono, FC em 3º, sem peso, gordura e FC em repouso) aplicado UMA vez também a quem já tinha painel salvo (Rod, 2026-12-10)
  useEffect(() => {
    if (h.layout.dashV === 5) return;
    setDash(undefined);
    setLayout({ order: [], hidden: [], tileOrder: [], tileHidden: [], dashV: 5 });
  }, [h.layout.dashV]);
  useEffect(() => {
    if (h.dash || h.isSample || !h.hasData || !h.syncedAt || arranging) return;
    const t = setTimeout(() => { if (firstList.current) { setDash(firstList.current as DashItem[]); setLayout({ order: [UNIFIED] }); } }, 8000);
    return () => clearTimeout(t);
  }, [h.dash, h.isSample, h.hasData, h.syncedAt, arranging]);
  const changed = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);
  const startEdit = () => { setMenu(false); setDraft(saved); };
  const finishEdit = () => { if (draft) { setDash(draft); setLayout({ order: [UNIFIED] }); } setDraft(null); };
  const discardEdit = () => (changed ? setAsk('discard') : setDraft(null));
  // Voltar do Android no modo de edição = Discard Changes (nunca sai da tela com o rascunho perdido sem perguntar)
  useEffect(() => {
    if (!arranging) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (changed) setAsk('discard'); else setDraft(null); return true; });
    return () => sub.remove();
  }, [arranging, changed]);

  // Recalcula ao virar o dia com a tela aberta (a chave de hoje entra nas dependências)
  const tk = todayKey();
  const byDate = useMemo(() => new Map(h.days.map((d) => [d.date, d])), [h.days]);

  // Esta semana (7 dias até hoje) contra os 7 anteriores
  const weekRows = useMemo(() => {
    const keys = (back: number) => Array.from({ length: 7 }, (_, i) => { const d = new Date(`${tk}T12:00:00`); d.setDate(d.getDate() - back - i); return dayKey(d); });
    const cur = keys(0), prev = keys(7);
    const vals = (ks: string[], f: Num) => ks.map((k) => byDate.get(k)).map((d) => (d ? f(d) : undefined)).filter(num);
    const row = (o: { id: string; icon: IconName; color: string; label: string; f: Num; agg: (xs: number[]) => number | undefined; fmt: (v: number) => string; pct: boolean; unit: string; better: boolean }) => {
      const a = o.agg(vals(cur, o.f)), b = o.agg(vals(prev, o.f));
      if (a == null && b == null) return null;
      const diff = a != null && b != null ? (o.pct ? (b ? ((a - b) / b) * 100 : null) : a - b) : null;
      return { id: o.id, icon: o.icon, color: o.color, label: o.label, cur: a != null ? o.fmt(a) : '–', prev: b != null ? o.fmt(b) : '–', diff, unit: o.unit, better: o.better };
    };
    return [
      row({ id: 'sleep', icon: 'moon', color: MC.sleep, label: 'Avg sleep', f: (d) => d.sleepMin, agg: mean, fmt: sleepTxt, pct: false, unit: ' min', better: true }),
      row({ id: 'steps', icon: 'footsteps', color: MC.steps, label: 'Avg steps', f: (d) => d.steps, agg: mean, fmt: n0, pct: true, unit: '%', better: true }),
      row({ id: 'rhr', icon: 'heart', color: MC.heart, label: 'Avg resting HR', f: (d) => d.restingHr, agg: mean, fmt: (v) => `${n0(v)} bpm`, pct: false, unit: ' bpm', better: false }),
      row({ id: 'kcal', icon: 'flame', color: MC.move, label: 'Active calories', f: (d) => d.activeKcal, agg: total, fmt: (v) => `${n0(v)} kcal`, pct: true, unit: '%', better: true }),
    ].filter((r): r is NonNullable<typeof r> => r != null);
  }, [byDate, tk]);

  const toIntegrations = () => router.push(routes.integrations);
  const onSync = async () => {
    setSyncing(true);
    try { await sync(); } finally { setSyncing(false); }
  };
  const header = arranging ? (
    <Header title="Edit dashboard" onLeft={discardEdit} />
  ) : (
    <Header
      title="Health"
      right={(
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconButton name="apps-outline" onPress={() => setMenu(true)} testID="health-arrange" />
          <IconButton name="settings-outline" onPress={toIntegrations} testID="health-settings" />
        </View>
      )}
    />
  );

  // Sem relógio/pulseira e sem dados de exemplo: convite para conectar
  if (!h.hasData) {
    return (
      <Screen>
        {header}
        <ScrollView testID="health-index" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          <View style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}>
            <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="watch-outline" size={38} color={colors.primary} />
            </View>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, textAlign: 'center' }}>{h.connected ? 'No health data yet' : 'All your health in one place'}</Text>
            <Text style={{ fontSize: 15, color: colors.muted, textAlign: 'center' }}>
              {h.connected
                ? `${tr('Wear your device and let its app sync with')} ${PROVIDER_NAME}.`
                : 'Sleep, heart rate, HRV, steps and calories from your watch, band, ring or other device.'}
            </Text>
          </View>
          {h.connected ? (
            <Btn title="Sync now" icon="sync" loading={syncing} onPress={onSync} testID="health-sync" />
          ) : (
            <>
              <Btn title="Connect device" icon="watch-outline" onPress={toIntegrations} testID="health-connect-watch" />
              <Btn title="Try with sample data" icon="flask-outline" variant="secondary" onPress={() => setSample(true)} testID="health-try-sample" />
            </>
          )}
        </ScrollView>
      </Screen>
    );
  }

  const day = byDate.get(sel);
  const isToday = sel === tk;
  const r = readiness(h.days, sel, g.sleepMin);
  const ss = sleepScore(day, g.sleepMin);
  const hrvBase = vsBaseline(h.days, sel, (d) => d.hrv)?.base;
  const rhrBase = vsBaseline(h.days, sel, (d) => d.restingHr)?.base;
  /** Valor do dia contra a média dos 14 registros anteriores (mesma janela do `vsBaseline`), só com 3+ medidas nela. */
  const vsUsual = (f: Num) => {
    const cur = day ? f(day) : undefined;
    const xs = h.days.filter((d) => d.date < sel).slice(-14).map(f).filter(num);
    const base = mean(xs);
    if (!num(cur) || base == null || xs.length < MIN_BASE) return null;
    return { cur, base, diff: cur - base, pct: base ? (cur - base) / base : 0 };
  };
  const ctx: Ctx = { days: h.days, today: h.today, goals: g, sel, isToday, units, toDist: (m) => toDisplayDist(m, units), toWeight: (kg) => toDisplayWeight(kg, units), bp: h.isSample && !bp.length ? sampleBpMemo : bp, stress: stress.days, sessions: sessionsFor };
  // Fora da edição, o widget PADRÃO (id d-*) aparece quando o relógio já entregou aquele dado alguma vez; chega o dado, ele aparece sozinho.
  // Os que a pessoa adicionou ficam sempre. Na edição aparecem todos, para ela poder mover ou tirar.
  const withData = new Map<string, boolean>(); // por render (sem hook: esta parte vem depois de um return antecipado)
  const shows = (w: WItem) => {
    if (arranging || !w.id.startsWith('d-')) return true;
    if (!withData.has(w.m)) withData.set(w.m, hasMetricData(w.m, ctx));
    return withData.get(w.m)!;
  };
  const list = ((draft ?? saved) as WItem[]).filter(shows);
  if (!draft) firstList.current = list;

  // Anéis grandes do dia: legenda curta para caber em 360 px também na web (o ícone já diz que são passos)
  const rings: { id: string; icon: IconName; color: string; v?: number; goal: number; unit?: string }[] = [
    { id: 'move', icon: 'flame', color: MC.move, v: day?.activeKcal, goal: g.moveKcal, unit: 'kcal' },
    { id: 'exercise', icon: 'stopwatch', color: MC.exercise, v: day?.exerciseMin, goal: g.exerciseMin, unit: 'min' },
    { id: 'steps', icon: 'footsteps', color: MC.steps, v: day?.steps, goal: g.steps },
  ];

  // Resumo do dia (estilo Bevel/Fitbit, por regras): sono x meta, VFC e FC de repouso x média de 14 dias, passos x meta.
  // Cada fato tem um tom (-1 pior, 0 neutro, +1 melhor) e um peso; os 2 mais fortes viram as frases, puxando os do mesmo tom da prontidão.
  const facts: Fact[] = [];
  if (day?.sleepMin != null) {
    const short = g.sleepMin - day.sleepMin;
    if (short <= 0) facts.push({ id: 'sleep', text: 'You met your sleep goal', tone: 1, w: 1, a: sleepTxt(day.sleepMin) });
    else if (short <= 30) facts.push({ id: 'sleep', text: 'You slept close to your goal', tone: 0, w: 0.5, a: sleepTxt(day.sleepMin), b: sleepTxt(g.sleepMin) });
    else facts.push({ id: 'sleep', text: 'You slept less than your goal', tone: -1, w: 1 + Math.min(2, short / 60), a: sleepTxt(day.sleepMin), b: sleepTxt(g.sleepMin) });
  }
  const hv = vsUsual((d) => d.hrv);
  if (hv) {
    const p = Math.round(hv.pct * 100);
    const a = signed(p, `${fmtNum(Math.abs(p))}%`);
    // Mesma faixa do cartão Vitals (±20%): a frase nunca diz "mais baixa que o normal" com o selo da VFC verde
    if (hv.pct > HRV_TOL) facts.push({ id: 'hrv', text: 'Your HRV was higher than usual', tone: 1, w: 1 + Math.min(1, (hv.pct - HRV_TOL) * 5), a });
    else if (hv.pct < -HRV_TOL) facts.push({ id: 'hrv', text: 'Your HRV was lower than usual', tone: -1, w: 1 + Math.min(2, (-hv.pct - HRV_TOL) * 10), a });
    else facts.push({ id: 'hrv', text: 'Your HRV was within your usual range', tone: 0, w: 0.4 });
  }
  const rh = vsUsual((d) => d.restingHr);
  if (rh) {
    const bpm = Math.round(rh.diff);
    const a = signed(bpm, `${fmtNum(Math.abs(bpm))} bpm`);
    if (bpm >= 3) facts.push({ id: 'rhr', text: 'Your resting heart rate was higher than usual', tone: -1, w: 1 + Math.min(2, (bpm - 3) / 2), a });
    else if (bpm <= -3) facts.push({ id: 'rhr', text: 'Your resting heart rate was lower than usual', tone: 1, w: 1 + Math.min(1, (-bpm - 3) / 3), a });
    else facts.push({ id: 'rhr', text: 'Your resting heart rate was steady', tone: 0, w: 0.3 });
  }
  if (day?.steps != null) {
    if (day.steps >= g.steps) facts.push({ id: 'steps', text: 'You hit your step goal', tone: 1, w: 0.9, a: n0(day.steps) });
    // Hoje cedo os passos ainda são poucos por natureza: só ganham peso no fim da tarde
    else facts.push({ id: 'steps', text: isToday ? 'You are below your step goal so far' : 'You stayed below your step goal', tone: 0, w: isToday ? (hourNow() >= 17 ? 0.8 : 0.1) : 0.6, a: n0(day.steps), b: n0(g.steps) });
  }
  const dir = r ? (r.score >= 75 ? 1 : r.score >= 50 ? 0 : -1) : 0;
  const rank = (f: Fact) => f.w + (dir !== 0 && f.tone === dir ? 1 : 0);
  const shown = [...facts].sort((x, y) => rank(y) - rank(x)).slice(0, 2);
  // Sugestão de treino só para hoje (num dia passado o resumo é só o que aconteceu)
  const L = trainingLoad(sessionsFor, new Date(`${sel}T23:59:59`).getTime());
  const advLabel = r ? ADVICE_LABEL[trainAdvice(r.score, L.state)] : undefined;
  const tip = isToday && advLabel ? TIPS[advLabel] : undefined;

  // Sinais vitais na faixa (só os que têm valor no dia e média com 3+ medidas)
  const openMetric = (id: string) => router.push({ pathname: '/health/metric', params: { id } } as never);
  const vitals = VITALS.flatMap((v) => {
    const c = vsUsual(v.f);
    if (!c) return [];
    const dev = v.abs ? v.tol : c.base * v.tol; // meia largura da faixa típica
    const fmt = (x: number) => (v.id === 'resp' || v.id === 'spo2' ? n1(x) : n0(x));
    const ok = Math.abs(c.diff) <= dev;
    const d = c.diff, sign = d > 0 ? '+' : d < 0 ? '−' : '';
    const diffTxt = Math.abs(d) < dev * 0.15 ? tr('steady') : `${sign}${fmt(Math.abs(d))} ${tr('vs avg')}`;
    return [{ id: v.id, label: v.label, value: fmt(c.cur), unit: v.unit, cur: c.cur, lo: c.base - dev, hi: c.base + dev, ok, loTxt: fmt(c.base - dev), hiTxt: fmt(c.base + dev), diffTxt }];
  });

  const box = { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 } as const;
  const bands = [
    { range: '75–100', label: 'Ready to push', color: colors.success },
    { range: '50–74', label: 'Train normally', color: colors.warn },
    { range: '0–49', label: 'Take it easy', color: colors.danger },
  ];

  // ---- Painel: uma lista só (cartões fixos + widgets), na ordem salva; cada item treme, arrasta e tem o pincel ----
  const arrange = startEdit;
  const edit = (f: (d: WItem[]) => WItem[]) => setDraft((d) => (d ? f(d as WItem[]) : d));
  // Ajuste vazio ou igual ao padrão = tira a chave (sem `s` quando não sobra nada), para não contar como mudança
  const setSetting = (id: string, key: string, value: string) => edit((d) => d.map((w) => {
    if (w.id !== id) return w;
    const { [key]: _old, ...rest } = w.s ?? {};
    const def = settingsOf(w.m, w.v).find((x) => x.id === key)?.def;
    const s = value.trim() === '' || value === def ? rest : { ...rest, [key]: value };
    const { s: _s, ...base } = w;
    return Object.keys(s).length ? { ...base, s } : base;
  }));
  const actItem = list.find((w) => w.id === acting) ?? null;
  const configItem = list.find((w) => w.id === config) ?? null;
  const choose = (metric: string, v: number) => {
    edit((d) => (pick?.changing ? d.map((w) => (w.id === pick.changing ? { ...w, v } : w)) : [...d, { id: newWidgetId(), m: metric, v }]));
    setPick(null);
  };
  /** Cartões fixos que podem voltar pelo Add widget (os que não estão no painel). */
  const missingCards = CARDS.filter((cd) => !list.some((w) => cardOf(w.m)?.id === cd.id));
  const present: Record<string, boolean> = {
    activity: true, readiness: true, insight: true, vitals: vitals.length > 0, week: weekRows.length > 0, goals: true,
  };

  const cardNodes: Record<string, ReactNode> = {
    activity: (
      <Pressable onPress={() => router.push('/health/activity')} onLongPress={arrange} delayLongPress={380} testID="health-activity" style={box}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="flame" size={16} color={MC.move} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>Activity</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.faint} />
        </View>
        {/* Anéis concêntricos + legenda à direita (2026-12-04, como o print do Rodrigo) */}
        <ActivityPanel size={128} items={rings.map((x) => ({ id: x.id, label: x.id === 'move' ? 'Move' : x.id === 'exercise' ? 'Exercise' : 'Steps', color: x.color, icon: x.icon, value: x.v, goal: x.goal, unit: x.unit }))} />
      </Pressable>
    ),
    readiness: (
      <Pressable onPress={() => router.push({ pathname: '/health/metric', params: { id: 'readiness' } } as never)} onLongPress={arrange} delayLongPress={380} testID="health-readiness" style={box}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="speedometer" size={16} color={r ? scoreColor(r.score) : colors.muted} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>Readiness</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.faint} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Ring value={r ? r.score / 100 : 0} size={84} stroke={10} color={r ? scoreColor(r.score) : colors.faint}>
            <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{r ? r.score : '–'}</Text>
          </Ring>
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={2} style={{ fontSize: 18, fontWeight: '700', color: r ? scoreColor(r.score) : colors.muted }}>{advLabel ?? 'Not enough data'}</Text>
            <Text style={{ fontSize: 13, color: colors.muted }}>0–100</Text>
          </View>
        </View>
      </Pressable>
    ),
    // Resumo do dia em 1–2 frases + sugestão de treino (hoje)
    insight: (
      <Pressable testID="health-insight" style={box} onPress={() => facts.length > shown.length && setAllFacts((x) => !x)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="bulb" size={16} color={MC.calories} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>{isToday ? "Today's insight" : 'Day summary'}</Text>
          {!isToday && <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{shortDate(sel)}</Text>}
          {h.connected && isToday && (
            <Pressable onPress={onSync} hitSlop={10} disabled={syncing} testID="insight-refresh">
              {syncing ? <ActivityIndicator size="small" color={colors.muted} /> : <Ionicons name="refresh" size={17} color={colors.primary} />}
            </Pressable>
          )}
        </View>
        {shown.length === 0 && !tip && (
          <Text testID="insight-empty" style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>
            {isToday ? "Not enough data yet for today's summary. Wear your device tonight and it will show up after your next sync." : 'Not enough data for this day.'}
          </Text>
        )}
        {shown.length > 0 && !allFacts && (
          <Text style={{ fontSize: 15, lineHeight: 21, color: colors.text }}>
            {shown.map((f, i) => <FactText key={f.id} f={f} first={i === 0} />)}
          </Text>
        )}
        {allFacts && (
          <View style={{ gap: 6 }}>
            {[...facts].sort((x, y) => rank(y) - rank(x)).map((f) => (
              <View key={f.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                <Ionicons name={f.tone > 0 ? 'arrow-up-circle' : f.tone < 0 ? 'arrow-down-circle' : 'remove-circle'} size={16} color={f.tone > 0 ? colors.success : f.tone < 0 ? MC.calories : colors.muted} style={{ marginTop: 2 }} />
                <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.text }}><FactText f={f} first /></Text>
              </View>
            ))}
          </View>
        )}
        {facts.length > shown.length && (
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.primary }}>{allFacts ? tr('Show less') : `${tr('See all checks')} (${facts.length})`}</Text>
        )}
        {!!tip && !!r && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
            <Ionicons name={tip.icon} size={18} color={scoreColor(r.score)} />
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.text }}>{tip.text}</Text>
          </View>
        )}
      </Pressable>
    ),
    // Sinais vitais na faixa típica (como o Ultrahuman): toque abre Corpo e sinais vitais
    vitals: (
      <Pressable onLongPress={arrange} delayLongPress={380} testID="health-vitals" style={box}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="fitness" size={16} color={MC.heart} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>Vitals</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.faint} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, fontSize: 13, color: colors.muted }}>{vitals.filter((x) => x.ok).length}/{vitals.length} {tr('metrics within your range')}</Text>
        </View>
        <VitalRanges items={vitals} onPick={openMetric} />
      </Pressable>
    ),
    // Semana contra a anterior
    week: (
      <View style={{ gap: 14 }}>
        <HTitle title="This week vs last week" />
        <HCard>
          <Text style={{ color: colors.muted, fontSize: 12 }}>Last 7 days compared with the 7 days before.</Text>
          {weekRows.map((w) => (
            <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name={w.icon} size={18} color={w.color} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15 }}>{w.label}</Text>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{tr('Last week')}: {w.prev}</Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2, flexShrink: 0 }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{w.cur}</Text>
                <Delta diff={w.diff} unit={w.unit} higherIsBetter={w.better} />
              </View>
            </View>
          ))}
        </HCard>
      </View>
    ),
    // Metas (progresso do dia escolhido)
    goals: (
      <View style={{ gap: 14 }}>
        <HTitle title="Goals" right={<TextLink title="Edit goals" onPress={() => setEditing(true)} />} />
        <HCard>
          {GOALS.map((x) => {
            const cur = day ? x.get(day) : undefined;
            const goal = g[x.key];
            const gv = goalView(x);
            return (
              <LegendRow
                key={x.key}
                color={x.color}
                label={x.label}
                value={cur != null ? withUnit(`${gv.fmt(cur)} / ${gv.fmt(goal)}`, gv.unit) : withUnit(gv.fmt(goal), gv.unit)}
                frac={cur != null ? cur / Math.max(1, goal) : undefined}
              />
            );
          })}
        </HCard>
      </View>
    ),
  };

  return (
    <Screen>
      {header}
      <ScrollView
        testID="health-index"
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
        scrollEnabled={!sort.dragKey}
        refreshControl={h.connected && !arranging ? <RefreshControl refreshing={syncing} onRefresh={onSync} /> : undefined}
      >
        {h.isSample && <HealthNotice isSample onPress={toIntegrations} />}

        {/* Dias da Saúde (AS1): mesma faixa que desliza da H2 (DateScroller); o anel enche com a % da meta de passos.
            Dias sem dado ficam com o trilho vazio; futuros apagados. Toque escolhe o dia (sel). */}
        <View testID="health-days" style={{ gap: 6 }}>
          <DayHeader day={new Date(`${sel}T12:00:00`)} onToday={() => setSel(todayKey())} testID="health-day-header" />
          {(
            <DateScroller width={winW - 32} focus={new Date(`${sel}T12:00:00`)} renderDay={({ d, off, cw }: { d: Date; off: number; cw: number }) => {
              const k = dayKey(d);
              const x = byDate.get(k);
              return (
                <View testID={`health-day-${k}`} style={{ width: cw, alignItems: 'center' }}>
                  <WeekRings cellWidth={cw} selected={k === sel ? 0 : undefined} onPress={off > 0 ? undefined : () => setSel(k)}
                    days={[{ label: weekdayShort(d), day: d.getDate(), rings: [{ value: x?.steps != null ? x.steps / Math.max(1, g.steps) : 0, color: MC.steps }], today: off === 0, future: off > 0 }]} />
                </View>
              );
            }} />
          )}
        </View>

        {arranging && (
          <Text testID="health-arrange-hint" style={{ color: colors.muted, fontSize: 13, textAlign: 'center' }}>Touch and hold a card to move it. Tap the brush to change it.</Text>
        )}

        {list.length === 0 && (
          <View style={[box, { alignItems: 'center', paddingVertical: 24 }]}>
            <Ionicons name="grid-outline" size={28} color={colors.muted} />
            <Text style={{ fontSize: 15, color: colors.muted, textAlign: 'center' }}>Your dashboard is empty.</Text>
            {!arranging && <Btn title="Add widget" icon="add" variant="secondary" onPress={() => { setDraft(saved); setPick({}); }} testID="dash-add-empty" />}
          </View>
        )}

        <View testID="health-dashboard" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', rowGap: 12 }}>
          {inColumns(list, isHalf, (w, i) => {
            const card = cardOf(w.m);
            const tierH = pairTier(list, i, natH);
            const to = METRIC(w.m)?.to;
            let node: ReactNode = null;
            if (card) node = present[card.id] ? cardNodes[card.id] : null;
            else if (isFullWidget(w)) node = <DashWidget c={ctx} item={w} onPress={to && to !== '/health' ? () => router.push(to) : undefined} onLongPress={arrange} testID={`kpi-${w.m}`} />;
            else node = (
              <View onLayout={(e) => { const hh = Math.ceil(e.nativeEvent.layout.height); const nk = natKey(w); if (natH[nk] == null) setNatH((p) => (p[nk] == null ? { ...p, [nk]: hh } : p)); }}>
                <DashWidget c={ctx} item={w} onPress={to && to !== '/health' ? () => router.push(to) : undefined} onLongPress={arrange} testID={`kpi-${w.m}`} style={{ minHeight: tierH }} />
              </View>
            );
            // Cartão sem nada no dia escolhido: some fora da edição; na edição aparece apagado, para poder mover ou apagar
            if (!node && !arranging) return null;
            if (!node && card) node = (
              <View style={[box, { flexDirection: 'row', alignItems: 'center', opacity: 0.6 }]}>
                <Ionicons name={card.icon} size={16} color={card.color} />
                <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{card.label}</Text>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: colors.muted, textAlign: 'right' }}>Nothing for this day</Text>
              </View>
            );
            return (
              <EditItem
                key={w.id} id={w.id} sort={sort} editing={arranging} seed={i} testID={card ? `card-${card.id}` : `tile-${w.m}`}
                style={{ width: '100%' }} onEdit={() => setActing(w.id)} onLongPress={arrange}
              >
                {node}
              </EditItem>
            );
          })}
        </View>

        {/* Rodapé */}
        <View style={{ gap: 10, marginTop: 4 }}>
          {!!h.syncedAt && (
            <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>
              {tr('Last sync')}: {new Date(h.syncedAt).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            </Text>
          )}
          {h.connected && <Btn title="Sync now" variant="secondary" icon="sync" loading={syncing} onPress={onSync} testID="health-sync" />}
          {h.isSample && <TextLink title="Turn off sample data" onPress={() => setSample(false)} />}
          <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: 'center' }}>Not a medical device. Talk to a doctor about concerns.</Text>
        </View>
      </ScrollView>

      {/* Barra do modo de edição: Discard changes · Add widget · Done */}
      {arranging && (
        <View style={{ flexDirection: 'row', paddingTop: 8, paddingBottom: 4, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.bg }}>
          {([
            { icon: 'arrow-undo-outline', label: 'Discard changes', onPress: discardEdit, id: 'health-arrange-discard' },
            { icon: 'add', label: 'Add widget', onPress: () => setPick({}), id: 'dash-add' },
            { icon: 'checkmark', label: 'Done', onPress: finishEdit, id: 'health-arrange-done' },
          ] as const).map((b) => (
            <Pressable key={b.id} onPress={b.onPress} testID={b.id} accessibilityRole="button" style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
              <Ionicons name={b.icon} size={24} color={b.id === 'health-arrange-done' ? colors.primary : colors.text} />
              <Text numberOfLines={2} style={{ fontSize: 13, fontWeight: '600', textAlign: 'center', color: b.id === 'health-arrange-done' ? colors.primary : colors.text }}>{b.label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {!!pick && <WidgetPicker c={ctx} pick={pick} cards={missingCards} onClose={() => setPick(null)} onChoose={choose} />}

      <DashboardMenu visible={menu} onClose={() => setMenu(false)} onEdit={startEdit} onSettings={() => { setMenu(false); setDashSettings(true); }} />
      <DashboardSettings
        visible={dashSettings} onClose={() => setDashSettings(false)} sample={h.isSample} connected={h.connected}
        onSample={(v) => setSample(v)} onReset={() => { setDashSettings(false); setAsk('reset'); }}
      />
      <WidgetActions
        item={actItem} onClose={() => setActing(null)}
        onVariant={() => { if (actItem) setPick({ metric: actItem.m, changing: actItem.id }); setActing(null); }}
        onConfig={() => { setConfig(acting); setActing(null); }}
        onDuplicate={() => { edit((d) => d.flatMap((w) => (w.id === acting ? [w, { ...w, id: newWidgetId() }] : [w]))); setActing(null); }}
        onDelete={() => { edit((d) => d.filter((w) => w.id !== acting)); setActing(null); }}
      />
      {!!configItem && (
        <WidgetConfig
          c={ctx} item={configItem} sources={h.sources ?? []} connected={h.connected} sample={h.isSample} onClose={() => setConfig(null)}
          onVariant={() => setPick({ metric: configItem.m, changing: configItem.id })}
          onConnect={() => { setConfig(null); if (changed) { afterDiscard.current = toIntegrations; setAsk('discard'); } else { setDraft(null); toIntegrations(); } }}
          onSet={(key, value) => setSetting(configItem.id, key, value)}
        />
      )}
      <Dialog
        visible={ask === 'discard'} title="Discard changes?" message="Your dashboard goes back to how it was before editing." onClose={() => setAsk(null)}
        actions={[{ label: 'Keep editing', onPress: () => { afterDiscard.current = null; setAsk(null); } }, { label: 'Discard', danger: true, onPress: () => { setAsk(null); setDraft(null); const go = afterDiscard.current; afterDiscard.current = null; go?.(); } }]}
      />
      <Dialog
        visible={ask === 'reset'} title="Reset dashboard?" message="Cards and widgets go back to the default layout." onClose={() => setAsk(null)}
        actions={[{ label: 'Cancel', onPress: () => setAsk(null) }, { label: 'Reset', danger: true, onPress: () => { setAsk(null); setDraft(null); resetLayout(); setDash(undefined); } }]}
      />

      {/* Como a prontidão é calculada */}
      <Sheet visible={info} onClose={() => setInfo(false)} title="Readiness">
        <View style={{ gap: 14, paddingBottom: 8 }}>
          {r && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ring value={r.score / 100} size={56} stroke={7} color={scoreColor(r.score)}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{r.score}</Text>
              </Ring>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: scoreColor(r.score) }}>{r.label}</Text>
                <Text numberOfLines={1} style={{ fontSize: 13, color: colors.muted }}>{shortDate(sel)}</Text>
              </View>
            </View>
          )}
          <Text style={{ color: colors.text, fontSize: 14 }}>
            How ready your body looks for training, from 0 to 100. It compares last night&apos;s sleep, your HRV and your resting heart rate with your own 14-day average.
          </Text>
          <Factor color={MC.sleep} label="Sleep" weight="45%" value={ss != null ? `${tr('Score')} ${ss}` : '–'} base={day?.sleepMin != null ? sleepTxt(day.sleepMin) : undefined} />
          <Factor color={MC.hrv} label="HRV" weight="35%" value={day?.hrv != null ? `${n0(day.hrv)} ms` : '–'} base={hrvBase != null ? `${tr('14-day avg')} ${n0(hrvBase)} ms` : undefined} />
          <Factor color={MC.heart} label="Resting HR" weight="20%" value={day?.restingHr != null ? `${n0(day.restingHr)} bpm` : '–'} base={rhrBase != null ? `${tr('14-day avg')} ${n0(rhrBase)} bpm` : undefined} />
          <View style={{ gap: 6, paddingTop: 2 }}>
            {bands.map((b) => (
              <View key={b.range} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: b.color }} />
                <Text style={{ width: 56, color: colors.muted, fontSize: 13, fontVariant: ['tabular-nums'] }}>{b.range}</Text>
                <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 13 }}>{b.label}</Text>
              </View>
            ))}
          </View>
          <Text style={{ color: colors.muted, fontSize: 12 }}>Not a medical device.</Text>
          <Btn title="Got it" onPress={() => setInfo(false)} testID="health-readiness-ok" />
        </View>
      </Sheet>

      {/* Editar metas */}
      <Sheet visible={editing} onClose={() => setEditing(false)} title="Edit goals">
        <View style={{ gap: 2, paddingBottom: 8 }}>
          {GOALS.map((x) => {
            const v = g[x.key];
            const gv = goalView(x);
            const change = (dir: 1 | -1) => {
              const patch: Partial<Goals> = {};
              if (x.dist) {
                // De 0,5 em 0,5 km ou mi, encaixando no meio mais próximo (a meta antiga em metros pode não bater)
                // Próximo meio da grade na direção do toque (5 km = 3,1 mi: o "−" vai para 3,0, não 2,5); piso 0,5 e teto 100 km / 60 mi
                const per = M_PER[units.distance], at = v / per;
                const next = dir > 0 ? Math.floor(at * 2 + 1e-9) / 2 + 0.5 : Math.ceil(at * 2 - 1e-9) / 2 - 0.5;
                patch[x.key] = Math.round(Math.min(units.distance === 'mi' ? 60 : 100, Math.max(0.5, next)) * per);
              } else patch[x.key] = Math.min(x.max, Math.max(x.min, v + dir * x.step));
              setGoals(patch);
            };
            return (
              <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                <Ionicons name={x.icon} size={20} color={x.color} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{x.label}</Text>
                  <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12 }}>{x.sub}</Text>
                </View>
                {/* Passo a passo: cabe em 360 px (rótulo com ~120 px); valor grande e unidade pequena embaixo (na web o texto não encolhe) */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <StepBtn icon="remove" disabled={x.dist ? v / M_PER[units.distance] <= 0.5 + 1e-9 : v <= x.min} onPress={() => change(-1)} testID={`goal-${x.key}-minus`} />
                  <View style={{ width: 80, alignItems: 'center' }}>
                    <Text numberOfLines={1} style={{ color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{gv.fmt(v)}</Text>
                    {!!gv.unit && <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11 }}>{gv.unit}</Text>}
                  </View>
                  <StepBtn icon="add" disabled={x.dist ? v / M_PER[units.distance] >= (units.distance === 'mi' ? 60 : 100) - 1e-9 : v >= x.max} onPress={() => change(1)} testID={`goal-${x.key}-plus`} />
                </View>
              </View>
            );
          })}
          <Btn title="Done" onPress={() => setEditing(false)} style={{ marginTop: 8 }} testID="health-goals-done" />
        </View>
      </Sheet>
    </Screen>
  );
}

/** Altura natural guardada por widget E variação: trocar a variação mede de novo (senão ficava a altura da anterior). */
const natKey = (w: { id: string; v: number }) => `${w.id}:${w.v}`;
/** 3 alturas padrão dos cards médios (pt): baixo, médio e alto. Conteúdo maior que o alto usa a própria altura. */
const HALF_TIERS = [200, 225, 250];
/** Card médio (meia largura): nem widget largo nem card cheio. */
const isHalf = (w: { m: string; v: number }) => !isFullWidget(w as never) && !cardOf(w.m);
/**
 * Painel em duas colunas (Rod, 2026-12-11): cada sequência de cards médios entre dois largos vira duas colunas
 * (pares do grupo à esquerda, ímpares à direita), então o card pequeno não deixa buraco embaixo dele. Os largos
 * continuam ocupando a linha inteira entre os grupos. A ordem da lista (e do arrastar) é a mesma de antes.
 */
function inColumns<T extends { id: string; m: string; v: number }>(list: T[], half: (w: T) => boolean, render: (w: T, i: number) => ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  let run: [T, number][] = [];
  const flush = () => {
    if (!run.length) return;
    const cols = [run.filter((_, k) => k % 2 === 0), run.filter((_, k) => k % 2 === 1)];
    out.push(
      <View key={`cols-${run[0][0].id}`} style={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        {cols.map((col, c) => <View key={c} style={{ width: '48.5%', gap: 12 }}>{col.map(([w, i]) => render(w, i))}</View>)}
      </View>,
    );
    run = [];
  };
  list.forEach((w, i) => { if (half(w)) run.push([w, i]); else { flush(); out.push(render(w, i)); } });
  flush();
  return out;
}
/**
 * Altura mínima do card médio `i`: os dois da mesma linha só ficam iguais quando caem na mesma faixa (a faixa do
 * mais alto). De faixas diferentes, cada um fica na sua altura natural (0 = sem mínimo), e a coluna sobe o de baixo
 * (Rod, 2026-12-11). Enquanto a altura natural não foi medida, 0.
 */
function pairTier(list: { id: string; m: string; v: number }[], i: number, nat: Record<string, number>): number {
  if (!isHalf(list[i])) return 0;
  // posição na sequência de cards médios desde o último card largo: pares (0,1), (2,3)...
  let k = 0;
  for (let j = i - 1; j >= 0 && isHalf(list[j]); j--) k++;
  const mate = k % 2 === 0 ? list[i + 1] : list[i - 1];
  const hasMate = !!mate && isHalf(mate);
  const a = nat[natKey(list[i])], b = hasMate ? nat[natKey(mate)] : 0;
  if (a == null || (hasMate && b == null)) return 0;
  const tier = (x: number) => HALF_TIERS.find((t) => t >= x) ?? x;
  return hasMate && tier(b ?? 0) !== tier(a) ? 0 : tier(Math.max(a, b ?? 0));
}
