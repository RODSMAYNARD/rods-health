import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { Delta, fmtNum, HCard, HealthNotice, Hypnogram, HTitle, MC, RANGE_OPTIONS, RangeTabs, Ring, StackBar, STAGE_COLOR, TrendChart, type IconName, type RangeId } from '../kit';
import { PlainText, Text } from '../host';
import { routes } from '../host';
import { Btn, Header, Screen } from '../host';
import { bedtimeConsistency, dayKey, fmtClock, fmtSleep, setSample, setSelDay, sleepScore, todayKey, useHealth, vsBaseline, type DayHealth } from '../health';
import { locale, tr } from '../host';
import { colors } from '../host';
import { MockBand } from '../mock';
import { useNightSignals } from '../nightData';

/** Sono: nota da noite, linha da noite na cama, estágios (hipnograma + faixas típicas), tendências de 7/30 dias, médias, dívida de sono e dicas. */

type Range = RangeId;
type StageKey = 'deep' | 'light' | 'rem' | 'awake';
type RangeStatus = 'ok' | 'low' | 'high';

// Ordem da barra empilhada e da legenda. Faixa típica = fração da noite (dormindo + acordado), na mesma escala 0..1
// da barra de cada estágio. Referência geral, não diagnóstico.
const STAGES: { key: StageKey; label: string; range: [number, number] }[] = [
  { key: 'deep', label: 'Deep', range: [0.13, 0.23] },
  { key: 'light', label: 'Light sleep', range: [0.5, 0.6] },
  { key: 'rem', label: 'REM', range: [0.2, 0.25] },
  { key: 'awake', label: 'Awake', range: [0, 0.05] },
];
/** Faixa típica da nota do sono no gráfico (70 = "Good", 85 = "Great night", ver `verdict`). */
const SCORE_BAND: [number, number] = [70, 85];

const TIPS: { icon: IconName; text: string }[] = [
  { icon: 'alarm-outline', text: 'Keep the same bedtime and wake-up time, even on weekends.' },
  { icon: 'cafe-outline', text: 'Finish hard training and caffeine a few hours before bed.' },
  { icon: 'snow-outline', text: 'Sleep in a cool, dark and quiet room.' },
];

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);
const pad = (n: number) => String(n).padStart(2, '0');
/** fmtSleep com minutos inteiros (evita "7h 60m" quando a média vem quebrada). */
const sleepTxt = (m?: number) => fmtSleep(m == null ? undefined : Math.round(m));
/** Noite com estágios de verdade (sem estágios, o Health Connect grava a sessão inteira como "leve"). */
const hasBreakdown = (d: DayHealth) => (d.deepMin ?? 0) + (d.remMin ?? 0) > 0;
const verdict = (s: number) => (s >= 85 ? 'Great night' : s >= 70 ? 'Good' : s >= 50 ? 'Fair' : 'Poor');
const dateLabel = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
/** Horas no formato do idioma ("6,5h" em português); valor inteiro sem casa decimal ("Meta 8h"). */
const fmtHours = (v: number) => `${fmtNum(v, Number.isInteger(v) ? 0 : 1)}h`;
/** Situação do estágio frente à faixa típica, pelo % arredondado (o mesmo número que aparece na tela). */
const stageStatus = (pct: number, [lo, hi]: [number, number]): RangeStatus =>
  pct < Math.round(lo * 100) ? 'low' : pct > Math.round(hi * 100) ? 'high' : 'ok';

/** Últimos `n` dias (AAAA-MM-DD), do mais antigo até hoje. */
const lastKeys = (n: number, end?: string) => Array.from({ length: n }, (_, i) => {
  const d = end ? new Date(`${end}T12:00:00`) : new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (n - 1 - i));
  return dayKey(d);
});

/** Média circular de horários (23:30 e 00:30 dão 00:00, não 12:00). Devolve minutos do dia. */
const clockMean = (ms: number[]) => {
  if (!ms.length) return undefined;
  let sin = 0, cos = 0;
  for (const t of ms) {
    const d = new Date(t);
    const a = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 2 * Math.PI;
    sin += Math.sin(a); cos += Math.cos(a);
  }
  if (Math.hypot(sin, cos) < 1e-6) return undefined;
  const m = Math.round((Math.atan2(sin, cos) / (2 * Math.PI)) * 1440);
  return ((m % 1440) + 1440) % 1440;
};
const fmtMinOfDay = (m?: number) => (m == null ? '–' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);

function MiniStat({ label, value, flex = 1 }: { label: string; value: string; flex?: number }) {
  return (
    <View style={{ flex, minWidth: 0, gap: 2 }}>
      <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 15, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}

/** Duração com os números grandes e as letras das unidades pequenas ("7h 12m"), como nos apps de sono. Sem dado = "–". */
function BigDuration({ min, size = 28 }: { min?: number; size?: number }) {
  const big: TextStyle = { fontSize: size, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] };
  if (min == null) return <Text style={big}>–</Text>;
  const m = Math.round(min);
  const unit: TextStyle = { fontSize: Math.round(size * 0.55), fontWeight: '700', color: colors.muted };
  return (
    <Text numberOfLines={1} style={big}>
      {Math.floor(m / 60)}<Text style={unit}>h</Text>{' '}{pad(m % 60)}<Text style={unit}>m</Text>
    </Text>
  );
}

function NavArrow({ icon, onPress, testID }: { icon: IconName; onPress?: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={10} testID={testID}
      style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, opacity: onPress ? 1 : 0.35 }}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

/** Selo "dentro / abaixo / acima da faixa típica" (mesmas cores do InRangeChips do kit). */
function RangePill({ status }: { status: RangeStatus }) {
  const ok = status === 'ok';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: ok ? colors.successSoft : colors.warnSoft }}>
      <Ionicons name={ok ? 'checkmark-circle' : status === 'low' ? 'arrow-down' : 'arrow-up'} size={12} color={ok ? colors.success : colors.warn} />
      <Text numberOfLines={1} style={{ fontSize: 12, color: colors.text }}>{ok ? 'In range' : status === 'low' ? 'Low' : 'High'}</Text>
    </View>
  );
}

export default function SleepScreen() {
  const h = useHealth();
  const ref = h.selDate; // dia escolhido na tela Hoje
  const setSel = (k: string) => setSelDay(k);
  const [range, setRange] = useState<Range>('7');
  const [trend, setTrend] = useState<'time' | 'score'>('time');
  const goal = h.goals.sleepMin;
  const nights = useMemo(() => h.days.filter((d) => (d.sleepMin ?? 0) > 0), [h.days]);
  const byDate = useMemo(() => new Map(h.days.map((d) => [d.date, d] as const)), [h.days]);
  const goConnect = () => router.push(routes.integrations);

  if (!h.hasData) {
    return (
      <Screen>
        <Header title="Sleep" />
        <ScrollView testID="health-sleep" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          <HealthNotice isSample={false} onPress={goConnect} />
          <HCard style={{ alignItems: 'center', paddingVertical: 28, gap: 12 }}>
            <Ionicons name="moon" size={44} color={MC.sleep} />
            <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text, textAlign: 'center' }}>No sleep data yet</Text>
            <Text style={{ color: colors.muted, textAlign: 'center' }}>Wear your watch or band to bed to see your sleep score, stages and trends.</Text>
            <Btn title="Connect watch" icon="watch-outline" onPress={goConnect} style={{ alignSelf: 'stretch' }} testID="sleep-connect" />
            <Btn title="Try with sample data" variant="outline" icon="flask-outline" onPress={() => setSample(true)} style={{ alignSelf: 'stretch' }} testID="sleep-sample" />
          </HCard>
        </ScrollView>
      </Screen>
    );
  }

  // Noite escolhida (padrão: a mais recente com sono)
  const night = nights.find((d) => d.date === ref) ?? [...nights].reverse().find((d) => d.date <= ref);
  const pos = night ? nights.indexOf(night) : -1;
  const prev = pos > 0 ? nights[pos - 1] : undefined;
  const next = pos >= 0 && pos < nights.length - 1 ? nights[pos + 1] : undefined;

  // Período das tendências e médias
  const keys = lastKeys(Number(range), ref);
  const rangeNights = keys.map((k) => byDate.get(k)).filter((d): d is DayHealth => !!d && (d.sleepMin ?? 0) > 0);
  const staged = rangeNights.filter(hasBreakdown);
  const avgSleep = avg(rangeNights.map((d) => d.sleepMin!));
  const avgDeep = avg(staged.map((d) => d.deepMin ?? 0));
  const avgRem = avg(staged.map((d) => d.remMin ?? 0));
  // Leve: o que a noite registrou; sem o número, o que sobra do sono depois de profundo e REM
  const avgLight = avg(staged.map((d) => d.lightMin ?? Math.max(0, d.sleepMin! - (d.deepMin ?? 0) - (d.remMin ?? 0))));
  // Acordado: só noites que registraram esse número (ausente não vira 0 falso).
  const avgAwake = avg(staged.filter((d) => d.awakeMin != null).map((d) => d.awakeMin!));
  const avgBed = clockMean(rangeNights.filter((d) => d.bedtime != null).map((d) => d.bedtime!));
  const avgWake = clockMean(rangeNights.filter((d) => d.wakeTime != null).map((d) => d.wakeTime!));
  const consistency = bedtimeConsistency(rangeNights, Math.max(1, rangeNights.length));
  const week = lastKeys(7, ref).map((k) => byDate.get(k)).filter((d): d is DayHealth => !!d && (d.sleepMin ?? 0) > 0);
  // Dívida = saldo das 7 noites: o que faltou menos o que passou da meta (nunca negativa)
  const debt = week.length ? Math.max(0, week.reduce((s, d) => s + (goal - d.sleepMin!), 0)) : undefined;
  // Dicas pelo dado da pessoa (Rod, 2026-12-09): até 2, na ordem do que mais pesa; sem nada a apontar, as gerais
  const fill = (t: string, v: string) => tr(t).replace('{n}', v);
  const tips: { icon: IconName; title: string; text?: string }[] = [];
  if (debt != null && debt >= 120) tips.push({ icon: 'hourglass-outline', title: fill('You owe {n} of sleep this week.', sleepTxt(debt)), text: tr('Add 30 to 60 minutes a night until it is gone.') });
  if (consistency != null && consistency > 20) tips.push({ icon: 'alarm-outline', title: fill('Your bedtime varies by ±{n} min.', fmtNum(consistency)), text: avgBed != null ? fill('Try going to bed by {n} for the next 3 nights.', fmtMinOfDay(Math.round(avgBed / 15) * 15 % 1440)) : undefined });
  if (avgSleep != null && goal - avgSleep >= 30 && tips.length < 2) tips.push({ icon: 'bed-outline', title: fill('You sleep {n} less than your goal.', sleepTxt(goal - avgSleep)), text: tr('Go to bed a little earlier, 15 minutes at a time.') });
  if (avgDeep != null && avgSleep && avgDeep / avgSleep < 0.13 && tips.length < 2) tips.push({ icon: 'cafe-outline', title: tr('Deep sleep is below the typical range.'), text: tr('Finish hard training and caffeine a few hours before bed.') });
  tips.splice(2);
  if (!tips.length) TIPS.forEach((t) => tips.push({ icon: t.icon, title: tr(t.text) }));
  const sleepBars = keys.map((k) => { const d = byDate.get(k); const deep = d?.deepMin ?? 0, rem = d?.remMin ?? 0, light = Math.max(0, (d?.sleepMin ?? 0) - deep - rem);
    return { label: String(Number(k.slice(8))), value: d?.sleepMin ? Math.round(d.sleepMin / 6) / 10 : null,
      parts: deep + rem > 0 ? [{ value: deep, color: STAGE_COLOR.deep }, { value: light, color: STAGE_COLOR.light }, { value: rem, color: STAGE_COLOR.rem }] : undefined }; });
  const scorePts = keys.map((k) => ({ label: String(Number(k.slice(8))), value: sleepScore(byDate.get(k), goal) }));
  const avgScore = avg(scorePts.map((p) => p.value).filter((v): v is number => v != null));

  return (
    <Screen>
      <Header title="Sleep" />
      <ScrollView testID="health-sleep" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {h.isSample && <HealthNotice isSample onPress={goConnect} />}

        {!night ? (
          <HCard style={{ alignItems: 'center', paddingVertical: 28, gap: 12 }}>
            <Ionicons name="moon" size={44} color={MC.sleep} />
            <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text, textAlign: 'center' }}>No sleep recorded yet</Text>
            <Text style={{ color: colors.muted, textAlign: 'center' }}>Wear your watch or band to bed to see your sleep score, stages and trends.</Text>
          </HCard>
        ) : (
          <>
            {/* Seletor de noite */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <NavArrow icon="chevron-back" testID="sleep-prev" onPress={prev ? () => setSel(prev.date) : undefined} />
              <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
                <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{dateLabel(night.date)}</Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted, minHeight: 16 }}>{night.date === todayKey() ? 'Last night' : ''}</Text>
              </View>
              <NavArrow icon="chevron-forward" testID="sleep-next" onPress={next ? () => setSel(next.date) : undefined} />
            </View>

            <NightHero night={night} goal={goal} days={h.days} />

            <HTitle title="Sleep stages" />
            <StagesCard night={night} isSample={h.isSample} />
          </>
        )}

        <HTitle title="Trends" />
        <RangeTabs<Range> value={range} onChange={setRange} options={RANGE_OPTIONS} />
        {/* Tendências juntas (Rod, 2026-12-09): um cartão, seletor Tempo / Nota, média em destaque */}
        <HCard>
          <View style={{ alignSelf: 'flex-start', minWidth: 180 }}>
            <RangeTabs<'time' | 'score'> value={trend} onChange={setTrend} options={[{ id: 'time', label: 'Time' }, { id: 'score', label: 'Score' }]} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            {trend === 'time' ? <BigDuration min={avgSleep} /> : <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{avgScore != null ? fmtNum(avgScore) : '–'}</Text>}
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: colors.muted }}>{trend === 'time' ? `${tr('average')} · ${tr('goal')} ${fmtSleep(goal)}` : `${tr('average')} · ${tr('typical range')} 70–85`}</Text>
          </View>
          {trend === 'time'
            ? <TrendChart key={`t${range}`} data={sleepBars} color={MC.sleep} goal={goal > 0 ? goal / 60 : undefined} format={fmtHours} />
            : <TrendChart key={`s${range}`} kind="line" data={scorePts} color={MC.sleep} band={SCORE_BAND} />}
        </HCard>

        <HTitle
          title="Averages"
          right={<Text style={{ fontSize: 13, color: colors.muted }}>{rangeNights.length} {rangeNights.length === 1 ? 'night' : 'nights'}</Text>}
        />
        {/* Médias em 3 grupos (Rod, 2026-12-09): duração + dívida, horários, estágios */}
        <HCard>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Duration</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }} testID="sleep-avg">
              <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>Asleep per night</Text>
              <BigDuration min={avgSleep} />
              <PlainText numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>
                {tr('goal')} {fmtSleep(goal)}{avgSleep != null && goal - avgSleep >= 1 ? ` · ${tr('short by')} ${sleepTxt(goal - avgSleep)}` : ''}
              </PlainText>
            </View>
            {debt != null && (
              <View testID="sleep-debt" style={{ alignItems: 'flex-end', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: debt > 0 ? colors.warnSoft : colors.successSoft }}>
                <Text numberOfLines={1} style={{ fontSize: 12, color: colors.text }}>Sleep debt</Text>
                <PlainText numberOfLines={1} style={{ fontSize: 20, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{debt > 0 ? sleepTxt(debt) : '0h 00m'}</PlainText>
                <Text numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>Last 7 nights</Text>
              </View>
            )}
          </View>
        </HCard>

        <HCard>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Schedule</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <View style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Ionicons name="moon" size={13} color={MC.sleep} /><Text style={{ fontSize: 12, color: colors.muted }}>Bedtime</Text></View>
              <PlainText style={{ fontSize: 20, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtMinOfDay(avgBed)}</PlainText>
            </View>
            <View style={{ flex: 1, height: 2, borderRadius: 1, backgroundColor: colors.border, marginBottom: 12 }} />
            <View style={{ gap: 2, alignItems: 'flex-end' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text style={{ fontSize: 12, color: colors.muted }}>Wake-up</Text><Ionicons name="sunny" size={13} color={MC.calories} /></View>
              <PlainText style={{ fontSize: 20, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtMinOfDay(avgWake)}</PlainText>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }}>
            <Text numberOfLines={1} style={{ fontSize: 13, color: colors.text }}>Consistency</Text>
            <PlainText numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, color: colors.muted }}>
              <PlainText style={{ fontWeight: '700', color: colors.text }}>{consistency != null ? `±${fmtNum(consistency)} min` : '–'}</PlainText> {tr('at bedtime')}
            </PlainText>
          </View>
        </HCard>

        {staged.length > 0 && (
          <HCard>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Stages per night</Text>
            <StackBar parts={[{ value: avgDeep ?? 0, color: STAGE_COLOR.deep }, { value: avgLight ?? 0, color: STAGE_COLOR.light }, { value: avgRem ?? 0, color: STAGE_COLOR.rem }, { value: avgAwake ?? 0, color: STAGE_COLOR.awake }]} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 16 }}>
              {([['deep', 'Deep', avgDeep], ['light', 'Light sleep', avgLight], ['rem', 'REM', avgRem], ['awake', 'Awake', avgAwake]] as const).map(([k, l, v]) => (
                <View key={k} style={{ width: '46%', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: STAGE_COLOR[k] }} />
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: colors.text }}>{l}</Text>
                  <PlainText numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{v != null && v < 60 ? `${fmtNum(Math.round(v))} min` : sleepTxt(v)}</PlainText>
                </View>
              ))}
            </View>
          </HCard>
        )}

        <HTitle title="Sleep tips" />
        <HCard>
          {tips.map((t) => (
            <View key={t.title} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <Ionicons name={t.icon} size={18} color={MC.sleep} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 2 }}>
                <PlainText style={{ fontWeight: '700', color: colors.text }}>{t.title}</PlainText>
                {!!t.text && <PlainText style={{ fontSize: 13, color: colors.muted }}>{t.text}</PlainText>}
              </View>
            </View>
          ))}
          <Text style={{ fontSize: 12, color: colors.muted }}>Not a medical device. Talk to a doctor about concerns.</Text>
        </HCard>
      </ScrollView>
    </Screen>
  );
}

/** Cartão principal da noite: nota (anel), tempo dormindo x meta, veredito, linha da noite na cama e números da noite. */
function NightHero({ night, goal, days }: { night: DayHealth; goal: number; days: DayHealth[] }) {
  const score = sleepScore(night, goal);
  const slept = night.sleepMin ?? 0;
  const staged = hasBreakdown(night);
  const inBed = night.bedtime != null && night.wakeTime != null && night.wakeTime > night.bedtime ? (night.wakeTime - night.bedtime) / 60000 : undefined;
  const eff = staged && inBed ? Math.min(100, Math.round((slept / inBed) * 100)) : undefined;
  const vs = vsBaseline(days, night.date, (d) => d.sleepMin);
  // Frase da noite: hora de deitar vs média dos 14 dias anteriores; senão, sono vs meta
  const prevBeds = days.filter((d) => d.date < night.date && d.bedtime != null).slice(-14).map((d) => d.bedtime!);
  const usualBed = prevBeds.length >= 3 ? clockMean(prevBeds) : undefined;
  const bedMin = night.bedtime != null ? new Date(night.bedtime).getHours() * 60 + new Date(night.bedtime).getMinutes() : undefined;
  let lateBy = usualBed != null && bedMin != null ? bedMin - usualBed : undefined;
  if (lateBy != null) lateBy = ((lateBy + 720) % 1440 + 1440) % 1440 - 720; // diferença no relógio, entre -12h e +12h
  const fill = (t: string, v: string) => tr(t).replace('{n}', v);
  const insight = lateBy != null && lateBy >= 30
    ? `${fill('You went to bed {n} later than usual.', sleepTxt(lateBy))} ${fill('Try {n} tonight.', fmtMinOfDay(usualBed!))}`
    : lateBy != null && lateBy <= -30
      ? fill('You went to bed {n} earlier than usual.', sleepTxt(-lateBy))
      : goal > 0 && slept >= goal
        ? tr('You hit your sleep goal.')
        : goal > 0 && goal - slept >= 30
          ? fill('{n} short of your sleep goal.', sleepTxt(goal - slept))
          : undefined;
  const tone = score == null ? colors.muted : score >= 70 ? colors.success : score >= 50 ? colors.warn : colors.danger;
  return (
    <HCard>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Ring value={(score ?? 0) / 100} size={112} stroke={11} color={MC.sleep}>
          <Text style={{ fontSize: 30, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{score ?? '–'}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 11, color: colors.muted, maxWidth: 84 }}>Sleep</Text>
        </Ring>
        {/* Veredito no topo (Rod, 2026-12-09); meta e comparação numa linha só */}
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          {score != null && <Text numberOfLines={1} style={{ fontSize: 20, fontWeight: '800', color: tone }} testID="sleep-verdict">{verdict(score)}</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <BigDuration min={night.sleepMin} />
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: colors.muted }}>asleep</Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border }}>
            <View style={{ width: `${goal > 0 ? Math.min(1, slept / goal) * 100 : 0}%`, height: 6, borderRadius: 3, backgroundColor: MC.sleep }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 4 }}>
            <PlainText numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{tr('Sleep goal')} {fmtSleep(goal)}</PlainText>
            {vs != null && Math.round(vs.diff) !== 0 && (
              <>
                <PlainText style={{ fontSize: 12, color: colors.muted }}>·</PlainText>
                <Delta diff={vs.diff} unit=" min" />
                <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>vs 14 days</Text>
              </>
            )}
          </View>
        </View>
      </View>
      {!!insight && (
        <View testID="sleep-insight" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: colors.bg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }}>
          <Ionicons name="bulb-outline" size={16} color={colors.warn} style={{ marginTop: 1 }} />
          <PlainText style={{ flex: 1, fontSize: 13, color: colors.text }}>{insight}</PlainText>
        </View>
      )}
      <NightLine night={night} />
      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <MiniStat label="In bed" value={sleepTxt(inBed)} />
        <MiniStat label="Awake" value={staged ? fmtSleep(night.awakeMin) : '–'} />
        <MiniStat label="Efficiency" value={eff != null ? `${fmtNum(eff)}%` : '–'} />
      </View>
    </HCard>
  );
}

/**
 * Linha fina da noite na cama, do deitar (lua) ao acordar (sol): roxo = dormindo, laranja = acordado.
 * Sem pedaços guardados (noites com mais de 7 dias) a linha fica inteira em roxo; vãos sem registro ficam vazios.
 */
function NightLine({ night }: { night: DayHealth }) {
  const a = night.bedtime, b = night.wakeTime;
  if (a == null || b == null || b <= a) return null;
  const span = b - a;
  // Junta pedaços vizinhos do mesmo tipo (dormindo/acordado) para não aparecer emenda entre eles.
  const runs: { awake: boolean; a: number; b: number }[] = [];
  for (const s of [...(night.stages ?? [])].sort((x, y) => x.a - y.a)) {
    const awake = s.s === 'awake';
    const last = runs[runs.length - 1];
    if (last && last.awake === awake && s.a - last.b <= 60000) last.b = Math.max(last.b, s.b);
    else runs.push({ awake, a: s.a, b: s.b });
  }
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - a) / span) * 100));
  const clock: TextStyle = { fontSize: 13, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] };
  return (
    <View style={{ gap: 6 }} testID="sleep-timeline" accessibilityLabel={`${tr('Bedtime')} ${fmtClock(a)}, ${tr('Wake-up')} ${fmtClock(b)}`}>
      <View style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: runs.length ? colors.border : MC.sleep }}>
        {[...runs.filter((r) => !r.awake), ...runs.filter((r) => r.awake)].map((r, i) => {
          const left = pct(r.a);
          return (
            <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${left}%`, width: `${Math.min(100 - left, Math.max(0.8, pct(r.b) - left))}%`, backgroundColor: r.awake ? MC.awake : MC.sleep }} />
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name="moon" size={13} color={MC.sleep} />
          <Text style={clock}>{fmtClock(a)}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={clock}>{fmtClock(b)}</Text>
          <Ionicons name="sunny" size={13} color={MC.calories} />
        </View>
      </View>
    </View>
  );
}

/**
 * Estágios: hipnograma (só nas últimas 7 noites), barra empilhada e uma linha por estágio com a parte da noite (barra)
 * e a faixa típica (moldura na mesma escala), mais o selo dentro/abaixo/acima da faixa.
 */
function StagesCard({ night, isSample }: { night: DayHealth; isSample: boolean }) {
  const signals = useNightSignals(night.bedtime, night.wakeTime, isSample);
  const staged = hasBreakdown(night);
  const mins: Record<StageKey, number> = { deep: night.deepMin ?? 0, light: night.lightMin ?? 0, rem: night.remMin ?? 0, awake: night.awakeMin ?? 0 };
  const total = mins.deep + mins.light + mins.rem + mins.awake || 1;
  const [open, setOpen] = useState<StageKey | null>(null);
  return (
    <HCard>
      {/* Sem estágios de verdade, o "stages" guardado é um bloco único de "leve": não desenhar hipnograma falso. */}
      {staged && night.stages?.length ? (
        <Hypnogram key={night.date} segs={night.stages} hr={signals?.hr?.points.map((p) => ({ t: p.t, bpm: p.v }))} spo2={night.spo2} spo2Pts={signals?.spo2?.points} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="information-circle-outline" size={18} color={colors.muted} />
          <Text style={{ flex: 1, color: colors.muted, fontSize: 13 }}>{staged ? 'Stage details are kept for the last 7 nights' : 'Your device did not record stages'}</Text>
        </View>
      )}
      {staged && (
        <>
          <StackBar parts={STAGES.map((s) => ({ value: mins[s.key], color: STAGE_COLOR[s.key] }))} />
          {/* Lista compacta (Rod, 2026-12-09): cor, nome, tempo · %, selo; tocar abre a faixa típica */}
          {STAGES.map((s) => {
            const share = mins[s.key] / total; // parte da noite, mesma escala 0..1 da faixa
            const pct = Math.round(share * 100);
            const [lo, hi] = s.range;
            const isOpen = open === s.key;
            return (
              <Pressable key={s.key} onPress={() => setOpen(isOpen ? null : s.key)} style={{ gap: 6 }} testID={`sleep-stage-${s.key}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: STAGE_COLOR[s.key] }} />
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: colors.text }}>{s.label}</Text>
                  {/* Colunas de largura fixa: tempo, % e selo alinhados entre as linhas */}
                  <PlainText numberOfLines={1} style={{ width: 62, textAlign: 'right', fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtSleep(mins[s.key])}</PlainText>
                  <PlainText numberOfLines={1} style={{ width: 34, textAlign: 'right', fontSize: 13, color: colors.muted, fontVariant: ['tabular-nums'] }}>{fmtNum(pct)}%</PlainText>
                  <View style={{ width: 84 }}><RangePill status={stageStatus(pct, s.range)} /></View>
                </View>
                {isOpen && (
                  <View style={{ marginLeft: 20, gap: 4 }}>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border }}>
                      <View style={{ position: 'absolute', left: `${lo * 100}%`, width: `${(hi - lo) * 100}%`, top: -2, bottom: -2, borderRadius: 4, borderWidth: 1, borderColor: colors.muted }} />
                      <View style={{ width: `${Math.min(1, share) * 100}%`, height: 6, borderRadius: 3, backgroundColor: STAGE_COLOR[s.key] }} />
                    </View>
                    <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>Typical range {`${fmtNum(lo * 100)}–${fmtNum(hi * 100)}%`}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
          <Text style={{ fontSize: 12, color: colors.muted }}>Tap a stage to see its typical range.</Text>
        </>
      )}
    </HCard>
  );
}

