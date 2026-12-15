import { Ionicons } from '@expo/vector-icons';
import { GAP, upToNow } from '../core/gaps';
import { readAllBp } from '../bpData';
import { router, useLocalSearchParams } from 'expo-router';
import { DayNav } from '../dayNav';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { BigNum, LabeledValue, MinAvgMax, RelatedChips, DayReadings, STATUS_COLOR, LEVEL_COLORS, Delta, DayChart, PeriodChart, touchX, useTimeZoom, ZoomReset, fmtNum, HCard, HealthNotice, HTitle, MC, RANGE_OPTIONS, RangeTabs, TrendChart, type IconName, type RangeId, type TrendPoint } from '../kit';
import { Btn, Header, PlainText, Screen, Text, TextLink } from '../host';
import { addWater, dayKey, fmtClock, todayKey, readinessInfo, typicalRange, typicalStatus, useHealth, type DayHealth, type TypicalKey } from '../health';
import { colors, locale, routes, toDisplayDist, toDisplayWeight, tr, useHealthProfile, useTrainingSessions, withApp, type BpReading } from '../host';
import { fitDomain, pctAxis } from '../core/axis';
import { headlineDay, priorBase, usualRange } from '../core/detail';
import { ADVICE_LABEL, LOAD_HIGH, LOAD_LOW, dayAdvice, sampleSessions, trainAdvice, trainingLoad, type LoadState } from '../core/load';
import { fmtSleep, readiness, sleepScore } from '../health';
import { MockBand } from '../mock';
import { bpClass, sampleBp, stressCol, stressName } from '../catalog';
import { BpEmpty, BpNotice } from '../bpCard';
import { MeasureNow } from '../measure';
import { bpByDay } from '../core/metrics';
import { SLOT_MIN, stateOf, STRESS_STATES, stressSummary } from '../core/stress';
import { useStress } from '../stressData';
import { StressToday } from '../stressToday';
import { useDayHr, useHourly, useNightHrv, useNightResp, useNightSignals } from '../nightData';
import { nightLow, sampleHourly, type HourlyKind } from '../core/night';
import { waterHours } from '../core/water';
import { dayBounds } from '../core/time';
import { SourceLine } from '../origin';
import Day24Detail from './day24';

/**
 * Detalhe de UMA métrica (Rod, 2026-12-09: como Apple Saúde, Garmin e Fitbit, cada widget abre a sua tela).
 * Modelo único: valor do dia + status, abas de período, gráfico com a faixa típica, média/mín./máx. vs período anterior,
 * "o que é" e atalhos para as métricas vizinhas. Cada métrica é só uma entrada em METRICS.
 */

/** watch = média diária do estresse medido pelo relógio (quando houver, ela substitui a nossa estimativa). */
type Ctx = { days: DayHealth[]; watch?: Map<string, number>; today?: { date: string; avg?: number }; toW: (kg: number) => number; toD: (m: number) => number };
type Status = { text: string; color: string };
type Metric = {
  title: string; icon: IconName; color: string; unit: string; dec?: number;
  /** true = subir é bom; false = descer é bom; undefined = neutro (seta sem cor). */
  better?: boolean;
  /** Faixa típica = média de 30 dias ± esta fração. */
  band?: number;
  /** Faixa típica fixa [mín., máx.] em vez da média ± % (ex.: SpO2 95–100%). */
  fixedBand?: [number, number];
  /** Linhas de grade fixas do período (ex.: SpO2 90 e 95%). */
  ticks?: number[];
  value: (d: DayHealth, c: Ctx) => number | undefined;
  status?: (v: number, avg?: number) => Status | undefined;
  /** Status pela faixa pessoal (média dos 14 registros anteriores ± tol), o mesmo do card da home. */
  usual?: { tol: number; abs?: boolean };
  /** Faixa típica pela regra única (core/indicators): status, faixa do gráfico e comparação com a média dos 14 dias anteriores. */
  typical?: TypicalKey;
  about: string[];
  related: string[];
  extra?: (c: { h: ReturnType<typeof useHealth>; range: RangeId }) => ReactNode;
  /** true = o bloco extra vem logo abaixo do topo (ex.: a curva de hoje na Frequência). */
  extraTop?: boolean;
  /** true = medida de vez em quando: liga os pontos e abre em 90 dias. */
  sparse?: boolean;
  /** Peso em kg convertido para a unidade do perfil (kg ou lbs). */
  weight?: boolean;
  /** Distância em metros convertida para a unidade do perfil (km ou mi). */
  dist?: boolean;
  /** Subir ou descer não é bom nem ruim por si (peso, IMC): variação em cinza. */
  neutral?: boolean;
  /** Escala fixa do gráfico do período (ex.: estresse 0 a 100). */
  domain?: [number, number];
  /** Barras coloridas por valor (cor de cada dia) e linhas de grade fixas. */
  bars?: { color: (v: number) => string; ticks: number[] };
  /** true = o número grande é a média do dia (escreve "média do dia" ao lado). */
  avgLabel?: boolean;
};

const isNum = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);
const shiftKey = (k: string, n: number) => { const d = new Date(`${k}T12:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
const shortDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
/** Título da noite: "Noite passada" só quando é a noite do dia escolhido; se o relógio não mandou essa, diz de quando é. */
const nightTitle = (night: string, sel: string) => (night === sel ? tr('Last night') : tr('Night before {d}').replace('{d}', shortDate(night)));
/** Nome do dado na lista de origens (o mesmo que `collectSources` grava em health.ts). */
const SOURCE_KIND: Record<string, string> = {
  hr: 'Heart rate', rhr: 'Resting heart rate', hrv: 'HRV', spo2: 'Oxygen saturation', resp: 'Respiratory rate', vo2: 'VO2', weight: 'Weight', bodyfat: 'Body fat',
  steps: 'Steps', distance: 'Distance', calories: 'Calories', activeCal: 'Active calories', floors: 'Floors', active: 'Active time',
};
const dayLabel = (k: string) => (k === todayKey() ? tr('Today') : k === shiftKey(todayKey(), -1) ? tr('Yesterday') : shortDate(k));

const VO2_BANDS = (['Low', 'Below average', 'Average', 'Good', 'Excellent'] as const).map((l, i) => ({ l, c: LEVEL_COLORS[i] }));
const vo2Band = (v: number) => (v < 35 ? 0 : v < 42 ? 1 : v < 50 ? 2 : v <= 55 ? 3 : 4);

export const METRICS: Record<string, Metric> = {
  hrv: {
    title: 'HRV', icon: 'pulse', color: MC.hrv, unit: 'ms', better: true, typical: 'hrv',
    value: (d) => d.hrv,
    about: ['Heart rate variability is the small change in time between heartbeats, measured while you sleep.', 'Night HRV: the average of the readings while you slept. Higher than your usual often means you recovered well. Compare only with yourself: iPhone measures SDNN and Android RMSSD.'],
    related: ['rhr', 'stress', 'hr'],
    extraTop: true,
    extra: ({ h }) => <HrvNight h={h} />,
  },
  steps: {
    title: 'Steps', icon: 'footsteps', color: MC.steps, unit: 'steps', dec: 0, avgLabel: false,
    value: (d) => (d.steps != null ? d.steps : undefined),
    about: ['Steps counted by your phone or device through the day.', 'Moving a little every hour counts as much as one long walk.'],
    related: ['distance', 'activeCal', 'floors'],
    extraTop: true,
    extra: ({ h }) => <HourlyDay h={h} kind="steps" field="steps" color={MC.steps} unit="steps" div={1} dec={0} />,
  },
  distance: {
    title: 'Distance', icon: 'navigate', color: MC.distance, unit: '', dist: true, dec: 2, avgLabel: false,
    value: (d, c) => (d.distanceM != null ? c.toD(d.distanceM) : undefined),
    about: ['Distance walked or run, from your phone or device.'],
    related: ['steps', 'activeCal', 'floors'],
    extraTop: true,
    extra: ({ h }) => <HourlyDay h={h} kind="distance" field="distanceM" color={MC.distance} unit="" div={1} dec={2} dist />,
  },
  calories: {
    title: 'Calories', icon: 'flame', color: MC.calories, unit: 'kcal', dec: 0, avgLabel: false,
    value: (d) => (d.totalKcal != null ? d.totalKcal : undefined),
    about: ['All the energy you burned today: at rest plus moving.'],
    related: ['activeCal', 'steps', 'distance'],
    extraTop: true,
    extra: ({ h }) => <HourlyDay h={h} kind="calories" field="totalKcal" color={MC.calories} unit="kcal" div={1} dec={0} />,
  },
  activeCal: {
    title: 'Active calories', icon: 'flame-outline', color: MC.move, unit: 'kcal', dec: 0, avgLabel: false,
    value: (d) => (d.activeKcal != null ? d.activeKcal : undefined),
    about: ['Energy burned by moving and training, on top of what your body uses at rest.'],
    related: ['calories', 'steps', 'distance'],
    extraTop: true,
    extra: ({ h }) => <HourlyDay h={h} kind="activeCal" field="activeKcal" color={MC.move} unit="kcal" div={1} dec={0} />,
  },
  floors: {
    title: 'Floors', icon: 'trending-up', color: MC.floors, unit: 'floors', dec: 0, avgLabel: false,
    value: (d) => (d.floors != null ? d.floors : undefined),
    about: ['Floors climbed, counted by the barometer in your phone or device (about 3 m each).'],
    related: ['steps', 'distance', 'activeCal'],
    extraTop: true,
    extra: ({ h }) => <HourlyDay h={h} kind="floors" field="floors" color={MC.floors} unit="floors" div={1} dec={0} />,
  },
  active: {
    title: 'Active time', icon: 'timer-outline', color: MC.exercise, unit: 'min',
    value: (d) => d.exerciseMin,
    about: ['Minutes of brisk movement or exercise recorded by your device.', 'Health guidelines suggest about 150 minutes a week.'],
    related: ['steps', 'activeCal', 'distance'],
    extraTop: true,
    extra: ({ h }) => <HourlyDay h={h} kind="exercise" field="exerciseMin" color={MC.exercise} unit="min" div={1} dec={0} />,
  },
  weight: {
    title: 'Weight', icon: 'scale-outline', color: MC.weight, unit: 'kg', dec: 1, sparse: true, weight: true, neutral: true,
    value: (d, c) => (d.weightKg != null ? c.toW(d.weightKg) : undefined),
    about: ['From your smart scale or what you log in the Health app.', 'Weight swings 1 to 2 kg in a day with water and food: weigh at the same time, look at the trend.'],
    related: ['bodyfat', 'muscle', 'bmi'],
  },
  bodyfat: {
    title: 'Body fat', icon: 'scale-outline', color: MC.fat, unit: '%', dec: 1, sparse: true, better: false,
    value: (d) => d.bodyFatPct,
    about: ['Share of your weight that is fat, estimated by a smart scale.', 'Scales vary a lot between brands and with hydration: compare only readings from the same scale.'],
    related: ['weight', 'muscle', 'bodywater'],
  },
  muscle: {
    title: 'Muscle', icon: 'barbell-outline', color: MC.weight, unit: 'kg', dec: 1, sparse: true, weight: true, better: true,
    value: (d, c) => (d.muscleKg != null ? c.toW(d.muscleKg) : undefined),
    about: ['Muscle mass estimated by a smart scale.', 'Strength training with enough protein is what moves this number, slowly: look at months, not days.'],
    related: ['weight', 'bodyfat', 'bmr'],
  },
  bodywater: {
    title: 'Body water', icon: 'water-outline', color: MC.water, unit: '%', dec: 1, sparse: true, neutral: true, fixedBand: [45, 65],
    value: (d) => d.waterPct,
    status: (v) => (v >= 45 && v <= 65 ? { text: tr('Within the typical range'), color: STATUS_COLOR.ok } : { text: tr(v > 65 ? 'Above the typical range' : 'Below the typical range'), color: STATUS_COLOR.warn }),
    about: ['Share of your weight that is water, estimated by a smart scale.', 'Most adults are between 45 and 65%. It drops after a hard workout or a night of drinking.'],
    related: ['hydration', 'bodyfat', 'weight'],
  },
  bmi: {
    title: 'BMI', icon: 'body-outline', color: MC.bodyGood, unit: '', dec: 1, sparse: true, neutral: true, fixedBand: [18.5, 25],
    value: (d) => d.bmi,
    status: (v) => (v >= 18.5 && v <= 24.9 ? { text: tr('Within the typical range'), color: STATUS_COLOR.ok } : { text: tr(v > 24.9 ? 'Above the typical range' : 'Below the typical range'), color: STATUS_COLOR.warn }),
    about: ['Weight divided by height squared.', 'Healthy range is 18.5 to 25, but BMI does not tell muscle from fat: strong people often read high.'],
    related: ['weight', 'bodyfat', 'muscle'],
  },
  bmr: {
    title: 'BMR', icon: 'flame-outline', color: MC.calories, unit: 'kcal', sparse: true, neutral: true,
    value: (d) => d.bmr,
    about: ['Energy your body uses at complete rest in a day, estimated by your scale or watch.', 'More muscle raises it a little. Your total calories are this plus what you burn moving.'],
    related: ['calories', 'muscle', 'weight'],
  },
  bodyenergy: {
    title: 'Body energy', icon: 'flash-outline', color: MC.bodyGood, unit: '%',
    value: (d) => d.bodyEnergy,
    about: ['How charged your body is, from 0 to 100, as your device estimates it from sleep, stress and activity.', 'It fills up while you sleep and drains with training and stress.'],
    related: ['stress', 'hrv', 'rhr'],
  },
  hydration: {
    title: 'Hydration', icon: 'beaker-outline', color: MC.hydration, unit: 'L', dec: 1,
    value: (d) => d.hydrationL,
    about: ['Water you logged in the day.', 'A common target is about 2 to 3 L a day, more on training days and in heat.'],
    related: ['bodywater', 'calories', 'steps'],
    // Nenhum relógio mede: a pessoa anota aqui, no dia escolhido (só no aparelho; nunca no modo de exemplo)
    extraTop: true,
    // Gráfico do dia voltou (Rod, 2026-12-12: tinha saído na reversão a6c0bae de 09/12)
    extra: ({ h }) => (
      <>
        {!h.isSample && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn title="+ 250 ml" variant="secondary" onPress={() => addWater(h.selDate, 0.25)} testID="water-add" style={{ flex: 1 }} />
            <Btn title="+ 500 ml" variant="secondary" onPress={() => addWater(h.selDate, 0.5)} style={{ flex: 1 }} />
            <Btn title="− 250 ml" variant="secondary" onPress={() => addWater(h.selDate, -0.25)} style={{ flex: 1 }} />
          </View>
        )}
        <WaterDay h={h} />
      </>
    ),
  },

  spo2: {
    title: 'SpO2', icon: 'water', color: MC.spo2, unit: '%', domain: [85, 100], ticks: [90, 95], typical: 'spo2',
    value: (d) => d.spo2,
    about: ['Blood oxygen (SpO2) is how much of your blood carries oxygen, measured by your device, mostly while you sleep.', 'Most people stay between 95 and 100%. Short dips at night are common; if it often stays below 90%, talk to a doctor.'],
    related: ['resp', 'hr', 'hrv'],
    extraTop: true,
    extra: ({ h }) => <Spo2Night h={h} />,
  },
  resp: {
    title: 'Respiratory rate', icon: 'leaf', color: MC.resp, unit: 'br/min', dec: 1, better: false, typical: 'respRate',
    value: (d) => d.respRate,
    about: ['Breaths per minute while you sleep, measured by your device.', 'At rest most adults breathe 12 to 20 times a minute. A rise of a few breaths over your usual can come with illness, stress or a hard training day.'],
    related: ['spo2', 'hrv', 'rhr'],
    extraTop: true,
    extra: ({ h }) => <RespNight h={h} />,
  },
  rhr: {
    title: 'Resting HR', icon: 'heart', color: MC.heart, unit: 'bpm', better: false, typical: 'restingHr',
    value: (d) => d.restingHr,
    about: ['Your heart rate while fully at rest.', 'A lower trend usually comes with better fitness. A jump of several beats can mean stress, illness or a hard training day.'],
    related: ['hrv', 'hr', 'stress'],
    extraTop: true,
    extra: ({ h }) => <RhrNight h={h} />,
  },
  hr: {
    title: 'Heart rate', icon: 'heart', color: MC.heart, unit: 'bpm', avgLabel: true,
    // Hoje: a média da mesma curva do gráfico (para o número de cima bater com a linha tracejada)
    value: (d, c) => (c.today?.date === d.date && c.today.avg != null ? Math.round(c.today.avg) : d.avgHr),
    about: ['Your average heart rate across the day.', 'It rises with activity, heat, caffeine and stress, so look at the trend, not one day.'],
    related: ['rhr', 'hrv', 'vo2'],
    extraTop: true,
    extra: ({ h }) => <HrDay h={h} />,
  },
  vo2: {
    title: 'VO₂ max', icon: 'speedometer', color: MC.vo2, unit: 'ml/kg/min', dec: 1, better: true, sparse: true, extraTop: true,
    extra: ({ h }) => { const d = [...h.days].reverse().find((x) => x.date <= h.selDate && x.vo2max != null); return d?.vo2max != null ? <Vo2Scale v={d.vo2max} /> : null; },
    value: (d) => d.vo2max, status: (v) => ({ text: tr(VO2_BANDS[vo2Band(v)].l), color: VO2_BANDS[vo2Band(v)].c }),
    about: ['VO₂ max is how much oxygen your body can use during hard exercise. It is the usual measure of cardio fitness.', 'The bands are a rough guide and vary by age and sex.'],
    related: ['rhr', 'hr', 'hrv'],
  },
  stress: {
    title: 'Stress', icon: 'happy-outline', color: MC.stress, unit: '', better: false, domain: [0, 100], bars: { color: (v) => STRESS_STATES[stateOf(v) ?? 0].color, ticks: [30, 60, 80] },
    value: (d, c) => c.watch?.get(d.date), // só o medido: sem estimativa (Rod, 14/12)
    status: (v) => ({ text: tr(stressName(v)), color: stressCol(v) }),
    about: ['Read by your band, from 0 to 100. Days without a reading stay empty.'],
    related: ['hrv', 'rhr', 'hr'],
    // Sem estresse do aparelho não há leitura ao longo do dia: o lugar do gráfico do dia explica e leva à FC do dia.
    extraTop: true,
    extra: () => <StressNoDay />,
  },
};
function StressNoDay() {
  return (
    <View testID="stress-no-day" style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Through the day</Text>
      <Text style={{ fontSize: 12, lineHeight: 17, color: colors.muted }}>Your device doesn't measure stress through the day, so this score is one per day, from your HRV and resting heart rate.</Text>
      <TextLink title="See heart rate through the day" onPress={() => router.push('/health/metric?id=hr')} />
    </View>
  );
}

/** VFC da noite (deitar → acordar): as leituras do relógio com a hora, no mesmo gráfico da FC de hoje. */
/** Gráfico do dia da Frequência cardíaca (00 a 24 h) em qualquer dia escolhido: hoje usa a curva já sincronizada; os outros dias leem do Health. */
function HrDay({ h }: { h: ReturnType<typeof useHealth> }) {
  const isToday = h.selDate === todayKey() && h.today?.date === todayKey();
  const live = isToday ? h.today!.hr.map((p) => ({ t: p.t, v: p.bpm })) : [];
  const read = useDayHr(h.selDate, h.isSample);
  // Só o que já aconteceu (core/gaps): leitura com hora no futuro não entra no gráfico nem em "Mais recente"
  const pts = live.length > 1 ? upToNow(live) : read && upToNow(read);
  if (pts === undefined) return <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>;
  if (!pts) return <Text style={{ fontSize: 12, color: colors.muted }}>Your device didn't send heart rate readings for this day, only the daily value.</Text>;
  const last = pts[pts.length - 1];
  return (
    <>
      <DayChart points={pts} color={MC.heart} unit="bpm" />
      <PlainText style={{ fontSize: 12, color: colors.muted }}>{tr(isToday ? 'Latest' : 'Last reading')} {fmtNum(last.v)} bpm · {fmtClock(last.t)}</PlainText>
    </>
  );
}

/** SpO2 da noite do dia escolhido (deitar → acordar), com as leituras do relógio. */
function Spo2Night({ h }: { h: ReturnType<typeof useHealth> }) {
  const night = [...h.days].reverse().find((d) => d.date <= h.selDate && d.bedtime != null && d.wakeTime != null);
  const a = night?.bedtime, b = night?.wakeTime;
  const s = useNightSignals(a, b, h.isSample);
  if (a == null || b == null) return null;
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{nightTitle(night!.date, h.selDate)} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {clock(a)} – {clock(b)}</PlainText></PlainText>
      {s === undefined ? <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>
        : s.spo2 && s.spo2.points.length > 1 ? <DayChart points={s.spo2.points} color={MC.spo2} unit="%" gap={GAP.spo2} span={[a, b]} domain={(({ lo, hi }) => [lo, hi] as [number, number])(pctAxis(s.spo2.points.map((p) => p.v)))} resetLabel="Show whole night" />
        : <Text style={{ fontSize: 12, color: colors.muted }}>Your device didn't send SpO2 readings for this night, only the daily value.</Text>}
    </View>
  );
}

/** Respiração da noite do dia escolhido (deitar → acordar), com a faixa típica 12–20. */
/** Atividade do dia escolhido hora a hora (00 a 24 h): barras do kit, toque abre o balão, pinça amplia. */
function HourlyDay({ h, kind, field, color, unit: unit0, div, dec, dist }: { h: ReturnType<typeof useHealth>; kind: HourlyKind; field: keyof DayHealth; color: string; unit: string; div: number; dec: number; /** metros → unidade do perfil (km ou mi) */ dist?: boolean }) {
  const { profile } = useHealthProfile();
  const unit = dist ? profile.units.distance : unit0;
  const conv = (v: number) => (dist ? toDisplayDist(v, profile.units) : v / div);
  const total = h.days.find((d) => d.date === h.selDate)?.[field] as number | undefined;
  const hours = useHourly(kind, h.selDate, h.isSample, total);
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Through the day</Text>
      {hours === undefined ? <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>
        : hours && hours.some((v) => v > 0) ? <PeriodChart data={hours.map((v, i) => ({ label: `${String(i).padStart(2, '0')}:00`, value: conv(v) }))} color={color} kind="bar" unit={tr(unit)} dec={dec} />
        : <Text style={{ fontSize: 12, color: colors.muted }}>No hourly data from your phone or device for this day.</Text>}
    </View>
  );
}

/** Hidratação ao longo do dia: ml por hora das anotações (exemplo: o total do dia espalhado pelas horas). */
function WaterDay({ h }: { h: ReturnType<typeof useHealth> }) {
  const total = h.days.find((d) => d.date === h.selDate)?.hydrationL;
  const [s0, s1] = dayBounds(h.selDate);
  const now = new Date();
  const hours = h.isSample ? (total ? sampleHourly(total * 1000, h.selDate === todayKey() ? now.getHours() : 23) : null) : waterHours(h.waterLog?.[h.selDate], s0, s1);
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Through the day</Text>
      {hours && hours.some((v) => v > 0) ? <PeriodChart data={hours.map((v, i) => ({ label: `${String(i).padStart(2, '0')}:00`, value: v }))} color={MC.hydration} kind="bar" unit="ml" />
        : <Text style={{ fontSize: 12, color: colors.muted }}>{h.isSample ? 'No water logged this day.' : 'Log water with the buttons above to see it through the day.'}</Text>}
    </View>
  );
}

function RespNight({ h }: { h: ReturnType<typeof useHealth> }) {
  const night = [...h.days].reverse().find((d) => d.date <= h.selDate && d.bedtime != null && d.wakeTime != null);
  const a = night?.bedtime, b = night?.wakeTime;
  const s = useNightResp(a, b, h.isSample);
  if (a == null || b == null) return null;
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{nightTitle(night!.date, h.selDate)} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {clock(a)} – {clock(b)}</PlainText></PlainText>
      {s === undefined ? <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>
        : s && s.points.length > 1 ? <DayChart points={s.points} color={MC.resp} unit={tr('br/min')} gap={GAP.resp} span={[a, b]} domain={fitDomain(s.points.map((p) => p.v), [10, 25])} resetLabel="Show whole night" />
        : <Text style={{ fontSize: 12, color: colors.muted }}>Your device didn't send breathing readings for this night, only the nightly value.</Text>}
    </View>
  );
}

/** FC da noite do dia escolhido: o sono é quando o coração fica de fato em repouso; o ponto mais baixo é a referência. */
function RhrNight({ h }: { h: ReturnType<typeof useHealth> }) {
  const night = [...h.days].reverse().find((d) => d.date <= h.selDate && d.bedtime != null && d.wakeTime != null);
  const a = night?.bedtime, b = night?.wakeTime;
  const s = useNightSignals(a, b, h.isSample);
  if (a == null || b == null) return null;
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{tr('Heart rate while you slept')} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {clock(a)} – {clock(b)}</PlainText></PlainText>
      {s === undefined ? <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>
        : s.hr && s.hr.points.length > 2 ? (() => {
          const low = nightLow(s.hr.points, a, b);
          const read = low && (low.phase === 'early' ? tr('Early in the night: your body recovered well.')
            : low.phase === 'mid' ? tr('In the middle of the night: a normal recovery.')
            : tr('Only near the end of the night: recovery was incomplete. Alcohol, a late meal, late training or stress often cause this.'));
          return (
            <>
              {low && <PlainText testID="rhr-night-read" style={{ fontSize: 13, lineHeight: 19, color: colors.text }}><PlainText style={{ fontWeight: '700' }}>{tr('Lowest {v} bpm at {t}.').replace('{v}', String(low.v)).replace('{t}', clock(low.t))}</PlainText> {read}</PlainText>}
              <DayChart points={s.hr.points} color={MC.heart} unit="bpm" span={[a, b]} resetLabel="Show whole night" mark={low ?? undefined} />
            </>
          );
        })()
        : <Text style={{ fontSize: 12, color: colors.muted }}>Your device didn't send heart rate readings for this night, only the daily value.</Text>}
      <Pressable testID="rhr-whole-day" onPress={() => router.replace({ pathname: '/health/metric', params: { id: 'hr' } } as never)} hitSlop={8}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: MC.heart }}>See the whole day</Text>
      </Pressable>
    </View>
  );
}

function HrvNight({ h }: { h: ReturnType<typeof useHealth> }) {
  const night = [...h.days].reverse().find((d) => d.date <= h.selDate && d.bedtime != null && d.wakeTime != null);
  const a = night?.bedtime, b = night?.wakeTime;
  const s = useNightHrv(a, b, h.isSample);
  if (a == null || b == null) return null;
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{nightTitle(night!.date, h.selDate)} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {clock(a)} – {clock(b)}</PlainText></PlainText>
      {s === undefined ? <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>
        : s && s.points.length > 1 ? <DayChart points={s.points} color={MC.hrv} unit="ms" gap={GAP.hrv} span={[a, b]} resetLabel="Show whole night" />
        : <Text style={{ fontSize: 12, color: colors.muted }}>Your device didn't send HRV readings for this night, only the daily value.</Text>}
    </View>
  );
}

/** Escala do VO₂ máx.: 5 faixas com o marcador na posição do valor (guia, muda com idade e sexo). */
const VO2_CUTS = [30, 35, 42, 50, 55, 62];
function Vo2Scale({ v }: { v: number }) {
  const i = vo2Band(v), lo = VO2_CUTS[i], hi = VO2_CUTS[i + 1];
  const at = (i + Math.max(0, Math.min(1, (v - lo) / (hi - lo)))) / 5;
  return (
    <View testID="vo2-scale" style={{ gap: 6, paddingTop: 4 }}>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {VO2_BANDS.map((b, k) => <View key={b.l} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: b.c, opacity: k === i ? 1 : 0.3 }} />)}
      </View>
      <View style={{ height: 0 }}>
        <View style={{ position: 'absolute', left: `${at * 100}%`, top: -17, marginLeft: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.surface, borderWidth: 3, borderColor: VO2_BANDS[i].c }} />
      </View>
      <View style={{ height: 14 }}>
        {VO2_CUTS.slice(1, 5).map((c, k) => <PlainText key={c} style={{ position: 'absolute', left: `${(k + 1) * 20}%`, width: 30, marginLeft: -15, textAlign: 'center', fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] }}>{c}</PlainText>)}
      </View>
    </View>
  );
}

export default function MetricDetail() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id === 'day24' ? <Day24Detail /> : id === 'bp' ? <BpMetric /> : id === 'load' ? <LoadMetric /> : id === 'readiness' ? <ReadinessMetric /> : id === 'stress' ? <StressMetric /> : <Detail id={id && METRICS[id] ? id : 'hrv'} />;
}

/** Estresse: a leitura do relógio vence; a nossa estimativa só aparece quando o relógio não mede (Rod, 2026-12-09). */
/** Rótulo e cor de cada estado da carga (cores do kit). */
const loadState = (k: LoadState): { label: string; color: string } => ({
  base: { label: 'Building your baseline', color: colors.muted as string },
  low: { label: 'Below your normal', color: MC.water },
  ok: { label: 'Productive range', color: STATUS_COLOR.ok },
  high: { label: 'Above the safe jump', color: STATUS_COLOR.warn },
})[k];
const ADVICE = {
  push: { title: ADVICE_LABEL.push, text: 'You recovered well and your load is under control.', icon: 'flash' as const, color: STATUS_COLOR.ok },
  normal: { title: ADVICE_LABEL.normal, text: 'Follow your plan at the usual effort.', icon: 'barbell' as const, color: MC.hrv },
  easy: { title: ADVICE_LABEL.easy, text: 'Your body is still absorbing recent training. A light session or a rest day pays off.', icon: 'leaf' as const, color: STATUS_COLOR.warn },
};

/**
 * Carga de treino (Rod, 2026-12-09): séries de trabalho dos treinos do próprio Reps, nesta semana vs a média das 4 anteriores.
 * Fica junto da Prontidão: a decisão do dia sai das duas.
 */
/** Cor da nota 0-100 (a mesma do cartão de cima e do card da grade). */
const readyColor = (s?: number | null) => (s == null ? colors.muted : s >= 75 ? colors.success : s >= 50 ? colors.warn : colors.danger);

/**
 * Prontidão (Rod, 2026-12-09): uma só, aberta pelo cartão de cima e pelo card da grade. Nota, de onde ela vem
 * (sono 45%, VFC 35%, FC em repouso 20%, contra a média dos 14 dias), decisão do dia com a carga e a tendência.
 */
function ReadinessMetric() {
  const h = useHealth();
  const [range, setRange] = useState<RangeId>('30');
  const real = useTrainingSessions();
  const end = new Date(`${h.selDate}T23:59:59`).getTime();
  const L = trainingLoad(h.isSample ? sampleSessions(end) : real, end);
  const r = readiness(h.days, h.selDate, h.goals.sleepMin);
  const info = readinessInfo(h.days, h.selDate, h.goals.sleepMin);
  const partOf = (k: 'sleep' | 'hrv' | 'rhr') => info.parts.find((p) => p.key === k)?.score;
  const advKey = r ? trainAdvice(r.score, L.state) : null;
  const adv = advKey ? ADVICE[advKey] : null;
  const day = h.days.find((d) => d.date === h.selDate);
  const ss = day ? sleepScore(day, h.goals.sleepMin) : null;
  const n = Number(range);
  const keys = Array.from({ length: n }, (_, i) => shiftKey(h.selDate, -(n - 1 - i)));
  const series = keys.map((k) => ({ label: shortDate(k), value: readiness(h.days, k, h.goals.sleepMin)?.score }));
  const vals = series.map((x) => x.value).filter(isNum);
  const st = loadState(L.state);
  /** Linha de uma parte da prontidão: valor do dia, peso e a nota da parte (0–100) numa barra; sem dado = "não entrou na conta". */
  const Row = ({ label, weight, value, sub, part }: { label: string; weight: string; value: string; sub?: string; part?: number }) => (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{label}</Text>
          {!!sub && <PlainText style={{ fontSize: 12, color: colors.muted }}>{sub}</PlainText>}
        </View>
        <PlainText style={{ fontSize: 15, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</PlainText>
        <PlainText style={{ width: 40, textAlign: 'right', fontSize: 12, color: colors.muted }}>{weight}</PlainText>
      </View>
      {part != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
            <View style={{ width: `${Math.max(2, Math.min(100, part))}%`, height: 6, borderRadius: 3, backgroundColor: readyColor(part) }} />
          </View>
          <PlainText style={{ width: 40, textAlign: 'right', fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{fmtNum(Math.round(part))}</PlainText>
        </View>
      ) : (
        <Text style={{ fontSize: 12, color: colors.muted }}>No data, not counted</Text>
      )}
    </View>
  );
  return (
    <Screen>
      <Header title="Readiness" />
      <ScrollView testID="health-metric-readiness" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {h.isSample && <HealthNotice isSample onPress={() => router.push(routes.integrations)} />}
        <DayNav h={h} />

        <HCard>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="speedometer" size={16} color={readyColor(r?.score)} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '700', color: readyColor(r?.score) }}>Readiness</Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>0–100</Text>
          </View>
          <Text testID="metric-status" style={{ fontSize: 20, fontWeight: '800', color: readyColor(r?.score) }}>{advKey ? ADVICE_LABEL[advKey] : info.pending ? 'Building your baseline' : 'Not enough data'}</Text>
          <BigNum value={r ? fmtNum(r.score) : '–'} />
          {adv && <Text style={{ fontSize: 13, lineHeight: 19, color: colors.muted }}>{adv.text}</Text>}
          {info.pending ? (
            <View testID="readiness-pending" style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {Array.from({ length: info.pending.need }, (_, i) => (
                  <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < info.pending!.have ? MC.hrv : colors.border }} />
                ))}
              </View>
              <PlainText style={{ fontSize: 13, color: colors.muted }}>{tr('{a} of {b} days').replace('{a}', fmtNum(info.pending.have)).replace('{b}', fmtNum(info.pending.need))}</PlainText>
              <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Readiness compares your HRV and resting heart rate with your own average. It appears after 3 days of readings.</Text>
            </View>
          ) : !r && <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Sync a night of sleep, HRV or resting heart rate to get your readiness.</Text>}
        </HCard>

        {r && (
          <>
            <HTitle title="Where it comes from" />
            <HCard>
              <Row label={tr('Sleep score')} weight="45%" part={partOf('sleep')} value={ss != null ? fmtNum(ss) : '–'} sub={day?.sleepMin != null ? fmtSleep(day.sleepMin) : undefined} />
              <Row label={tr('HRV')} weight="35%" part={partOf('hrv')} value={day?.hrv != null ? `${fmtNum(day.hrv)} ms` : '–'} sub={r.hrvBase != null ? `${tr('14-day avg')} ${fmtNum(r.hrvBase)} ms` : undefined} />
              <Row label={tr('Resting HR')} weight="20%" part={partOf('rhr')} value={day?.restingHr != null ? `${fmtNum(day.restingHr)} bpm` : '–'} sub={r.rhrBase != null ? `${tr('14-day avg')} ${fmtNum(r.rhrBase)} bpm` : undefined} />
              {info.missing.length > 0 && <Text style={{ fontSize: 12, lineHeight: 17, color: colors.muted }}>Parts without data are left out and the others are reweighted.</Text>}
            </HCard>
          </>
        )}

        <HTitle title="Training vs recovery" />
        <Pressable testID="readiness-load" onPress={() => router.push({ pathname: '/health/metric', params: { id: 'load' } } as never)}>
          <HCard>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="trending-up" size={18} color={MC.exercise} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>Training load</Text>
                <Text style={{ fontSize: 12, color: st.color }}>{st.label}</Text>
              </View>
              <PlainText style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{L.ratio != null ? `${fmtNum(L.ratio, 1)}×` : `${fmtNum(L.acute)} ${tr('sets')}`}</PlainText>
              <Ionicons name="chevron-forward" size={14} color={colors.faint} />
            </View>
          </HCard>
        </Pressable>

        <RangeTabs<RangeId> value={range} onChange={setRange} options={RANGE_OPTIONS} />
        <HCard>
          <PeriodChart key={`ready-${range}`} data={series} color={MC.hrv} unit="" domain={[0, 100]} ticks={[50, 75]} />
          <MinAvgMax min={vals.length ? fmtNum(Math.min(...vals)) : undefined} avg={vals.length ? fmtNum(mean(vals) ?? 0) : undefined} max={vals.length ? fmtNum(Math.max(...vals)) : undefined} />
        </HCard>

        <HTitle title="About" />
        <HCard>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Readiness mixes last night's sleep (45%), your HRV (35%) and resting heart rate (20%), each against your own 14-day average.</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>The advice also looks at your training load: after a big jump in sets it suggests going light even if you slept well.</Text>
          <Text style={{ fontSize: 11, lineHeight: 16, color: colors.muted }}>Our own estimate, not a medical device.</Text>
        </HCard>
      </ScrollView>
    </Screen>
  );
}

function LoadMetric() {
  const h = useHealth();
  const real = useTrainingSessions();
  const end = new Date(`${h.selDate}T23:59:59`).getTime();
  const sessions = h.isSample ? sampleSessions(end) : real; // MOCK = só exemplo, nunca misturado com o real
  const L = trainingLoad(sessions, end);
  const st = loadState(L.state);
  const ready = readiness(h.days, h.selDate, h.goals.sleepMin); // mesma meta de sono do cartão de cima
  const advKey = dayAdvice(ready?.score, L.state);
  const adv = advKey ? ADVICE[advKey] : null;
  const hhmm = (at: number) => new Date(at).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' });
  const lo = L.chronic != null ? Math.round(L.chronic * LOAD_LOW) : null, hi = L.chronic != null ? Math.round(L.chronic * LOAD_HIGH) : null;
  return (
    <Screen>
      <Header title="Training load" />
      <ScrollView testID="health-metric-load" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {h.isSample && <HealthNotice isSample onPress={() => router.push(routes.integrations)} />}
        <DayNav h={h} />

        <HCard>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="trending-up" size={16} color={MC.exercise} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '700', color: MC.exercise }}>Training load</Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>Last 7 days</Text>
          </View>
          <Text testID="metric-status" style={{ fontSize: 20, fontWeight: '800', color: st.color }}>{st.label}</Text>
          <BigNum value={L.ratio != null ? `${fmtNum(L.ratio, 1)}×` : fmtNum(L.acute)} unit={L.ratio != null ? tr('your normal') : tr('sets')} />
          <PlainText style={{ fontSize: 13, color: colors.muted }}>
            {fmtNum(L.acute)} {tr('sets this week')}{L.chronic != null ? ` · ${tr('normal')} ${fmtNum(L.chronic)} (${tr('productive')} ${lo}–${hi})` : ''}
          </PlainText>
          {L.state === 'base' && <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Log workouts for 3 weeks and the comparison with your normal appears here.</Text>}
        </HCard>

        <HTitle title="Training vs recovery" />
        <HCard>
          {adv && (
            <View testID="load-advice" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
              <Ionicons name={adv.icon} size={20} color={adv.color} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{adv.title}</Text>
                <Text style={{ fontSize: 13, lineHeight: 19, color: colors.muted }}>{adv.text}</Text>
              </View>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10, ...(adv ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 } : null) }}>
            <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/health/metric', params: { id: 'readiness' } } as never)} testID="load-readiness">
              <LabeledValue label="Readiness" value={ready ? fmtNum(ready.score) : undefined} unit={advKey ? tr(ADVICE_LABEL[advKey]) : ''} />
            </Pressable>
            <LabeledValue label="Load" value={L.ratio != null ? `${fmtNum(L.ratio, 1)}×` : undefined} unit={tr(st.label)} />
          </View>
        </HCard>

        <HTitle title="Sets per week" />
        <HCard>
          <PeriodChart data={L.weeks.map((w) => ({ label: shortDate(dayKey(new Date(w.end))), value: w.sets, color: L.chronic != null && w.sets > L.chronic * LOAD_HIGH ? STATUS_COLOR.warn : MC.exercise }))}
            color={MC.exercise} kind="bar" unit={tr('sets')} band={lo != null && hi != null ? [lo, hi] : undefined} bandNote={null} label="Sets" />
        </HCard>

        {L.recent.length > 0 && (
          <>
            <HTitle title="Workouts this week" />
            <HCard>
              {L.recent.map((s) => (
                <View key={s.at} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <PlainText style={{ width: 64, fontSize: 13, color: colors.muted }}>{hhmm(s.at)}</PlainText>
                  <PlainText numberOfLines={1} style={{ flex: 1, fontSize: 14, color: colors.text }}>{tr(s.title)}</PlainText>
                  <PlainText style={{ fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{s.sets} <PlainText style={{ fontSize: 12, fontWeight: '400', color: colors.muted }}>{tr('sets')}</PlainText></PlainText>
                </View>
              ))}
            </HCard>
          </>
        )}

        <HTitle title="About" />
        <HCard>
          <PlainText style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>{withApp("Load counts the working sets of the workouts you log in Reps (warm-ups don't count), this week against the average of the 4 weeks before.")}</PlainText>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Between 0.8× and 1.3× your normal is where you get stronger. A jump above that is when injuries and fatigue pile up: raise the load gradually.</Text>
          <Text style={{ fontSize: 11, lineHeight: 16, color: colors.muted }}>Our own estimate, not a medical device.</Text>
        </HCard>
      </ScrollView>
    </Screen>
  );
}

/**
 * Pressão arterial (Rod, 2026-12-09): a tela Corpo tinha tudo junto; agora a pressão tem a sua tela, no mesmo modelo das outras.
 * Topo = última medição até o dia escolhido + classificação; medições do dia; período com sistólica e diastólica (média de cada dia).
 */
function BpMetric() {
  const h = useHealth();
  const [range, setRange] = useState<RangeId>('30');
  const [list, setList] = useState<BpReading[]>([]);
  useEffect(() => {
    let on = true;
    readAllBp().then((r) => { if (on) setList(h.isSample && !r.length ? sampleBp() : r); });
    return () => { on = false; };
  }, [h.isSample]);
  const end = new Date(`${h.selDate}T23:59:59`).getTime();
  const upTo = list.filter((r) => r.at <= end).sort((a, b) => a.at - b.at);
  const last = upTo[upTo.length - 1];
  const cls = last ? bpClass(last.systolic, last.diastolic) : undefined;
  const ofDay = upTo.filter((r) => dayKey(new Date(r.at)) === h.selDate).reverse();
  const n = Number(range);
  const keys = Array.from({ length: n }, (_, i) => shiftKey(h.selDate, -(n - 1 - i)));
  const days = bpByDay(list, keys);
  const inRange = list.filter((r) => keys.includes(dayKey(new Date(r.at))));
  const avgS = mean(inRange.map((r) => r.systolic)), avgD = mean(inRange.map((r) => r.diastolic));
  const hhmm = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return (
    <Screen>
      <Header title="Blood pressure" />
      <ScrollView testID="health-metric-bp" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {h.isSample && <HealthNotice isSample onPress={() => router.push(routes.integrations)} />}
        <DayNav h={h} />

        <HCard>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="speedometer-outline" size={16} color={MC.bp} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '700', color: MC.bp }}>Blood pressure</Text>
            {last && <PlainText style={{ fontSize: 12, color: colors.muted }}>{dayLabel(dayKey(new Date(last.at)))} · {hhmm(last.at)}</PlainText>}
          </View>
          {cls && <Text testID="metric-status" style={{ fontSize: 20, fontWeight: '800', color: cls.c }}>{cls.t}</Text>}
          <BigNum value={last ? `${fmtNum(last.systolic)}/${fmtNum(last.diastolic)}` : '–'} unit={last ? 'mmHg' : undefined} />
          {!last && <BpEmpty sourceNames={(h.sources ?? []).map((x) => x.name)} />}
          {!h.isSample && <MeasureNow kind="bp" onMeasured={(m) => { if (m.kind === 'bp') { const r = m.reading; setList((l) => [...l, r]); } }} />}
          <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Through the day</Text>
            <DayReadings day={h.selDate} readings={ofDay.map((r) => ({ t: r.at, hi: r.systolic, lo: r.diastolic, color: bpClass(r.systolic, r.diastolic).c }))} hiColor={MC.bpSys} loColor={MC.bpDia} unit="mmHg" ticks={[80, 120]} />
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
              {([['Systolic', MC.bpSys], ['Diastolic', MC.bpDia]] as const).map(([l, c]) => (
                <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c }} />
                  <Text style={{ fontSize: 12, color: colors.text }}>{l}</Text>
                </View>
              ))}
            </View>
          </View>
          {ofDay.length > 0 && (
            <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Readings this day</Text>
              {ofDay.map((r) => {
                const c = bpClass(r.systolic, r.diastolic);
                return (
                  <View key={r.at} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.c }} />
                    <PlainText style={{ width: 52, fontSize: 13, color: colors.muted, fontVariant: ['tabular-nums'] }}>{hhmm(r.at)}</PlainText>
                    <PlainText style={{ flex: 1, fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtNum(r.systolic)}/{fmtNum(r.diastolic)} <PlainText style={{ fontSize: 12, fontWeight: '400', color: colors.muted }}>mmHg</PlainText></PlainText>
                    <Text style={{ fontSize: 12, color: c.c }}>{c.t}</Text>
                  </View>
                );
              })}
            </View>
          )}
          {last && <SourceLine h={h} text={`${last.source ?? withApp('your band, read by Reps')} · ${tr('newest reading')} ${dayLabel(dayKey(new Date(last.at)))} ${hhmm(last.at)}`} />}
        </HCard>

        <RangeTabs<RangeId> value={range} onChange={setRange} options={RANGE_OPTIONS} />
        <HCard>
          <PeriodChart key={`bp-${range}`} data={days.map((d) => ({ label: shortDate(d.date), value: d.diastolic }))} color={MC.bpDia} label="Diastolic"
            lines={[{ label: 'Systolic', color: MC.bpSys, values: days.map((d) => d.systolic) }]} unit="mmHg" />
          <MinAvgMax
            min={inRange.length ? `${Math.min(...inRange.map((r) => r.systolic))}/${Math.min(...inRange.map((r) => r.diastolic))}` : undefined}
            avg={avgS != null && avgD != null ? `${fmtNum(avgS)}/${fmtNum(avgD)}` : undefined}
            max={inRange.length ? `${Math.max(...inRange.map((r) => r.systolic))}/${Math.max(...inRange.map((r) => r.diastolic))}` : undefined} />
          {inRange.length > 0 && <PlainText style={{ fontSize: 12, color: colors.muted }}>{inRange.length} {tr('Readings').toLowerCase()}</PlainText>}
        </HCard>

        <HTitle title="About" />
        <HCard>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Systolic is the pressure when the heart beats; diastolic, between beats.</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>Measure sitting and at rest, at the same times of day, and look at the trend, not one reading.</Text>
          <BpNotice />
        </HCard>
      </ScrollView>
    </Screen>
  );
}

function StressMetric() {
  const h = useHealth();
  const stress = useStress(h.isSample);
  const watch = new Map<string, number>();
  stress.days.forEach((d) => { const a = stressSummary(d.values).avg; if (a != null) watch.set(d.date, Math.round(a)); });
  return <Detail id="stress" watch={watch.size ? watch : undefined} />;
}

function Detail({ id, watch }: { id: string; watch?: Map<string, number> }) {
  const { profile } = useHealthProfile();
  const units = profile.units;
  const b0 = METRICS[id];
  const base: Metric = b0.weight ? { ...b0, unit: units.weight } : b0.dist ? { ...b0, unit: units.distance } : b0;
  const m: Metric = id === 'stress' && watch
    ? { ...base, status: (v) => { const i = stateOf(v); return i == null ? undefined : { text: tr(STRESS_STATES[i].label), color: STRESS_STATES[i].color }; },
        extraTop: true, avgLabel: true, extra: ({ h }) => <StressToday h={h} />,
        about: ['Measured by your device through the day, from 1 to 100. The number here is the daily average.', 'It reads your heart rhythm while you are still: rest, a calm walk or breathing exercises bring it down.'] }
    : base;
  const h = useHealth();
  const [range, setRange] = useState<RangeId>(base.sparse ? '90' : '30');
  const [liveHr, setLiveHr] = useState<{ bpm: number; at: number } | null>(null);
  const tb = h.today?.hr.map((p) => p.bpm) ?? [];
  const c: Ctx = { days: h.days, watch, today: h.today ? { date: h.today.date, avg: mean(tb) } : undefined, toW: (kg) => toDisplayWeight(kg, units), toD: (m) => toDisplayDist(m, units) };
  const fmt = (v?: number) => (isNum(v) ? fmtNum(v, m.dec ?? 0) : undefined);
  const rd = (x: number) => { const k = 10 ** (m.dec ?? 0); return Math.round(x * k) / k; };
  const val = (d?: DayHealth) => (d ? m.value(d, c) : undefined);

  // Valor do dia escolhido (o mesmo do gráfico do dia); só métrica esparsa usa a leitura mais recente até ele
  const ref = h.selDate;
  const latest = headlineDay(h.days, ref, val, !!m.sparse);
  const v = val(latest);
  const prior30 = latest ? h.days.filter((d) => d.date < latest.date && d.date >= shiftKey(latest.date, -30)).map(val).filter(isNum) : [];
  const avg30 = prior30.length >= 3 ? mean(prior30) : undefined;
  const pb = m.usual && latest ? priorBase(h.days, latest.date, val) : undefined;
  const ur = m.usual && isNum(v) && pb != null ? usualRange(v, pb, m.usual.tol, m.usual.abs) : undefined;
  // Faixa típica pela regra única (média dos 14 dias anteriores ± tolerância, mín. 3 dias): o mesmo do widget e do selo da Hoje
  const typ = m.typical && latest ? typicalStatus(h.days, latest.date, m.typical) : undefined;
  const tRange = m.typical && latest ? typicalRange(h.days, latest.date, m.typical) : undefined;
  const avgRef = m.typical ? tRange?.base : avg30;
  const st = m.typical
    ? typ && { text: tr(typ.ok ? 'In your usual range' : typ.dir === 'above' ? 'Above your usual' : 'Below your usual'), color: typ.ok ? STATUS_COLOR.ok : STATUS_COLOR.warn }
    : m.usual
      ? ur && { text: tr(ur.ok ? 'In your usual range' : ur.dir === 'above' ? 'Above your usual' : 'Below your usual'), color: ur.ok ? STATUS_COLOR.ok : STATUS_COLOR.warn }
      : isNum(v) ? m.status?.(v, avg30) : undefined;

  // Período e período anterior (mesmo tamanho)
  const n = Number(range);
  const keys = Array.from({ length: n }, (_, i) => shiftKey(ref, -(n - 1 - i)));
  const byDate = new Map(h.days.map((d) => [d.date, d] as const));
  const data: (TrendPoint & { color?: string })[] = keys.map((k) => { const v = val(byDate.get(k)); return { label: shortDate(k), value: v, color: isNum(v) && m.bars ? m.bars.color(v) : undefined }; });
  const xs = data.map((p) => p.value).filter(isNum);
  // FC: mínima e máxima de verdade do período (dos batimentos do dia), não a menor/maior média diária
  const realMin = id === 'hr' ? keys.map((k) => byDate.get(k)?.minHr).filter(isNum) : [], realMax = id === 'hr' ? keys.map((k) => byDate.get(k)?.maxHr).filter(isNum) : [];
  const lowHi: [number | undefined, number | undefined] = [
    realMin.length ? Math.min(...realMin) : xs.length ? Math.min(...xs) : undefined,
    realMax.length ? Math.max(...realMax) : xs.length ? Math.max(...xs) : undefined,
  ];
  const prev = Array.from({ length: n }, (_, i) => val(byDate.get(shiftKey(ref, -(2 * n - 1 - i))))).filter(isNum);
  const pAvg = mean(xs), prevAvg = mean(prev);
  const band = m.fixedBand ?? (tRange ? ([rd(tRange.lo), rd(tRange.hi)] as [number, number]) : m.band && avg30 != null && prior30.length >= 5 ? ([Math.round(avg30 * (1 - m.band)), Math.round(avg30 * (1 + m.band))] as [number, number]) : undefined);

  return (
    <Screen>
      <Header title={m.title} />
      <ScrollView testID={`health-metric-${id}`} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {(h.isSample || !h.hasData) && <HealthNotice isSample={h.isSample} onPress={() => router.push(routes.integrations)} />}
        <DayNav h={h} />

        <HCard>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name={m.icon} size={16} color={m.color} />
            <PlainText numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '700', color: m.color }}>{tr(m.title)}</PlainText>
            {latest && <PlainText style={{ fontSize: 12, color: colors.muted }}>{id === 'stress' ? `${tr(watch ? 'From your device' : 'Our estimate')} · ` : ''}{dayLabel(latest.date)}</PlainText>}
          </View>
          {st && <PlainText testID="metric-status" style={{ fontSize: 20, fontWeight: '800', color: st.color }}>{st.text}</PlainText>}
          <BigNum value={fmt(v) ?? '–'} unit={isNum(v) ? (m.avgLabel ? (m.unit ? `${m.unit} · ${tr('daily avg')}` : tr('daily avg')) : m.unit) : undefined} />
          {isNum(v) && avgRef != null && rd(v - avgRef) !== 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Delta diff={rd(v - avgRef)} unit={m.unit ? ` ${m.unit}` : ''} higherIsBetter={m.neutral ? null : m.better ?? true} digits={m.dec ?? 0} />
              <Text style={{ fontSize: 12, color: colors.muted }}>{m.typical ? 'vs 14-day avg' : 'vs 30-day avg'}</Text>
            </View>
          )}
          {!isNum(v) && <Text style={{ color: colors.muted }}>{h.hasData ? 'No data from your device for this day.' : 'No data from your device yet.'}</Text>}
          {isNum(v) && latest && latest.date !== ref && <PlainText style={{ fontSize: 12, color: colors.muted }}>{tr('No reading on this day. Showing the latest, from')} {dayLabel(latest.date)}.</PlainText>}
          {id === 'hr' && !h.isSample && <MeasureNow kind="hr" onMeasured={(r) => { if (r.kind === 'hr') setLiveHr(r); }} />}
          {liveHr && id === 'hr' && <PlainText testID="hr-measured" style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{tr('Now')} ({fmtClock(liveHr.at)}): {liveHr.bpm} bpm</PlainText>}
          {m.extraTop && m.extra?.({ h, range })}
          <SourceLine h={h} kind={SOURCE_KIND[id]} own={id === 'hydration'} text={id === 'stress' ? (watch ? withApp('your band, read by Reps') : tr('our estimate, from your HRV and resting heart rate')) : undefined} />
        </HCard>

        <RangeTabs<RangeId> value={range} onChange={setRange} options={RANGE_OPTIONS} />
        <HCard>
          <PeriodChart key={`${id}-${range}`} data={data} color={id === 'hr' ? MC.hrAvg : m.color} lines={id === 'hr' ? [
            { label: 'Lowest', color: MC.hrMin, values: keys.map((k) => byDate.get(k)?.minHr) },
            { label: 'Highest', color: MC.hrMax, values: keys.map((k) => byDate.get(k)?.maxHr) },
          ] : undefined} band={band} unit={m.unit ? tr(m.unit) : m.unit} dec={m.dec} connect={m.sparse} domain={m.domain} kind={m.bars ? 'bar' : 'line'} ticks={m.bars?.ticks ?? m.ticks} bandNote={m.fixedBand ? null : undefined} />
          <MinAvgMax unit={m.unit ? tr(m.unit) : ''} min={lowHi[0] != null ? fmt(lowHi[0]) : undefined} avg={fmt(pAvg)} max={lowHi[1] != null ? fmt(lowHi[1]) : undefined} />
          {pAvg != null && prevAvg != null && rd(pAvg - prevAvg) !== 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Delta diff={rd(pAvg - prevAvg)} unit={m.unit ? ` ${m.unit}` : ''} higherIsBetter={m.neutral ? null : m.better ?? true} digits={m.dec ?? 0} />
              <Text style={{ fontSize: 12, color: colors.muted }}>vs previous period</Text>
            </View>
          )}
        </HCard>

        {!m.extraTop && m.extra?.({ h, range })}

        <HTitle title="About" />
        <HCard>
          {m.about.map((t) => <Text key={t} style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>{t}</Text>)}
          <Text style={{ fontSize: 11, color: colors.muted }}>Not a medical device. Talk to a doctor about concerns.</Text>
        </HCard>

        <RelatedChips items={m.related.map((r) => ({ id: r, title: tr(METRICS[r].title), icon: METRICS[r].icon, color: METRICS[r].color }))}
          onPick={(r) => router.replace({ pathname: '/health/metric', params: { id: r } } as never)} />
      </ScrollView>
    </Screen>
  );
}
