/**
 * Detalhe de um assunto só (o do widget tocado): cartão do dia, abas de período logo abaixo e a tendência.
 * O cartão do dia usa o mesmo cálculo do widget (`METRIC(id).build`), então os números sempre batem.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { BpNotice } from './bpCard';
import { METRIC, sampleBp, type Ctx } from './catalog';
import { bpByDay, DAY_FIELD, intOf, rangeKeys, rangeStats } from './core/metrics';
import { DayChart } from './dayChart';
import { intradayOf, setSample, todayKey, useHealth, type DayHealth } from './health';
import { Btn, colors, hasStress, Header, locale, radius, readBloodPressure, routes, Screen, Text, toDisplayDist, toDisplayWeight, tr, useHealthProfile, type BpReading } from './host';
import { fmtNum, HCard, HealthNotice, HTitle, LegendRow, RANGE_OPTIONS, RangeTabs, TrendChart, type RangeId } from './kit';
import { MockBand } from './mock';
import { StressDetail } from './stressDetail';

/** Indicadores calculados por nós: o valor de cada dia vem do próprio cálculo do cartão. */
const DERIVED = ['stress', 'readiness', 'load'];
/** Assuntos que também têm uma visão geral (zonas, passos por hora…): o detalhe leva até ela. */
const OVERVIEW: Record<string, { to: '/health/heart' | '/health/activity'; label: string }> = {
  heart: { to: '/health/heart', label: 'See all heart data' },
  steps: { to: '/health/activity', label: 'See all activity' },
};
/** Sinais do corpo aparecem em linha; totais do dia, em barras. */
const LINE = ['hrv', 'rhr', 'heart', 'spo2', 'resp', 'weight', 'bodyfat', 'vo2', 'load'];
const ONE_DECIMAL = ['resp', 'weight', 'bodyfat', 'vo2', 'distance'];
const ABOUT: Record<string, string> = {
  stress: 'Our own estimate from your HRV and resting heart rate compared with your last 14 days. It is not the band reading shown in the other tabs.',
  readiness: 'Our own score from sleep, HRV and resting heart rate compared with your last 14 days.',
  load: 'Active calories of the last 7 days, compared with your last 4 weeks.',
};

/** Assuntos com gráfico do dia (00–24 h): batimentos em linha ou passos por hora. */
const DAY_CHART: Record<string, 'hr' | 'steps'> = { heart: 'hr', rhr: 'hr', steps: 'steps' };

const parseKey = (k: string) => new Date(`${k}T12:00:00`);
const shortDate = (k: string) => parseKey(k).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

function Box({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 18, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
      <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{label}</Text>
    </View>
  );
}

/** Pressão no período: máxima e mínima (média de cada dia) e as últimas medições. */
function BpHistory({ readings, sel, range }: { readings: BpReading[]; sel: string; range: RangeId }) {
  const days = bpByDay(readings, rangeKeys(sel, Number(range)));
  const last = [...readings].sort((a, b) => b.at - a.at).slice(0, 5);
  const when = (at: number) => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <>
      {([['Systolic', '#E5484D', (d: (typeof days)[number]) => d.systolic], ['Diastolic', '#3B82F6', (d: (typeof days)[number]) => d.diastolic]] as const).map(([title, color, f]) => (
        <HCard key={title} style={{ gap: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{title}</Text>
          <TrendChart key={range} data={days.map((d) => ({ label: shortDate(d.date), value: f(d) }))} kind="line" color={color} format={(v) => fmtNum(v)} unit=" mmHg" />
        </HCard>
      ))}
      <HTitle title="Latest readings" />
      <HCard style={{ gap: 10 }}>
        {last.map((r) => <LegendRow key={r.at} color="#E5484D" label={when(r.at)} value={`${fmtNum(r.systolic)}/${fmtNum(r.diastolic)} mmHg`} />)}
      </HCard>
    </>
  );
}

export function MetricDetail({ id }: { id: string }) {
  const h = useHealth();
  const { profile } = useHealthProfile();
  const units = profile.units;
  const [range, setRange] = useState<RangeId>('7');
  const [bp, setBp] = useState<BpReading[]>([]);
  const fakeBp = useMemo(() => sampleBp(), []);
  useEffect(() => {
    if (id !== 'bp') return;
    let on = true;
    readBloodPressure().then((r) => { if (on) setBp(r); });
    return () => { on = false; };
  }, [id]);

  const def = METRIC(id);
  if (!def) return <Screen><Header title="Health" /></Screen>;

  const sel = h.selDate;
  const ctx: Ctx = {
    days: h.days, today: h.today, pastDays: h.pastDays, goals: h.goals, sel, isToday: sel === todayKey(), units,
    toDist: (m) => toDisplayDist(m, units), toWeight: (kg) => toDisplayWeight(kg, units), bp: h.isSample && !bp.length ? fakeBp : bp,
  };
  const spec = def.build(ctx);

  const byDate = new Map(h.days.map((d) => [d.date, d] as const));
  const field = DAY_FIELD[id];
  const valueOf = (k: string): number | undefined => {
    if (DERIVED.includes(id)) return byDate.has(k) ? intOf(def.build({ ...ctx, sel: k }).value) : undefined;
    const d: DayHealth | undefined = byDate.get(k);
    const v = d && field ? field(d) : undefined;
    if (v == null) return undefined;
    return id === 'weight' ? ctx.toWeight(v) : id === 'distance' ? ctx.toDist(v) : v;
  };
  const hasTrend = !!field || DERIVED.includes(id);
  const points = hasTrend ? rangeKeys(sel, Number(range)).map((k) => ({ label: shortDate(k), value: valueOf(k) })) : [];
  const stats = rangeStats(points.map((p) => p.value));
  const dec = ONE_DECIMAL.includes(id) ? 1 : 0;
  const unit = id === 'weight' ? units.weight : id === 'distance' ? units.distance : id === 'active' ? 'min' : spec.unit ?? '';
  const goal = id === 'steps' ? h.goals.steps : id === 'floors' ? h.goals.floors : id === 'active' ? h.goals.exerciseMin : id === 'activeCal' ? h.goals.moveKcal : id === 'distance' ? toDisplayDist(h.goals.distanceM, units) : undefined;
  const band = id === 'weight' || id === 'distance' ? undefined : (spec.series as { band?: [number, number] } | undefined)?.band;

  const body = (
    <>
        {h.isSample && <MockBand />}
        {(h.isSample || !h.hasData) && <HealthNotice isSample={h.isSample} onPress={() => router.push(routes.integrations)} />}
        {!h.hasData && <Btn title="Try with sample data" variant="outline" icon="flask-outline" onPress={() => setSample(true)} />}

        <HCard style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, color: colors.muted }}>{shortDate(sel)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text testID="metric-value" style={{ fontSize: 40, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{spec.valueLine ?? spec.value}</Text>
            {!!spec.unit && !spec.noData && <Text style={{ fontSize: 15, color: colors.muted }}>{spec.unit}</Text>}
          </View>
          {!!spec.status && <Text style={{ fontSize: 14, fontWeight: '700', color: spec.status.color }}>{spec.status.text}</Text>}
          {!!spec.goalText && !spec.noData && <Text style={{ fontSize: 13, color: colors.muted }}>{spec.goalText}</Text>}
          {!!spec.sub && <Text style={{ fontSize: 13, color: colors.muted }}>{spec.sub}</Text>}
          {!!spec.asOf && <Text style={{ fontSize: 13, color: colors.muted }}>{`${tr('Last reading')}: ${spec.asOf}`}</Text>}
        </HCard>

        {!!DAY_CHART[id] && (() => {
          const intra = intradayOf(h, sel);
          const rest = byDate.get(sel)?.restingHr;
          const hasHr = !!intra && intra.hr.length > 1;
          const hasSteps = !!intra && intra.stepsByHour.some((x) => x > 0);
          const ok = DAY_CHART[id] === 'hr' ? hasHr : hasSteps;
          return (
            <>
              <HTitle title="Through the day" />
              <HCard>
                {ok && intra && DAY_CHART[id] === 'hr' && (
                  <DayChart kind="line" day={sel} points={intra.hr.map((p) => ({ t: p.t, v: p.bpm }))} color={spec.color} unit="bpm" testID="metric-day-chart"
                    refLine={rest != null ? { v: rest, label: `${tr('Resting')} ${fmtNum(rest)}` } : undefined} />
                )}
                {ok && intra && DAY_CHART[id] === 'steps' && (
                  <DayChart kind="bars" day={sel} hours={intra.stepsByHour.map((v, i) => (sel === todayKey() && i > new Date().getHours() ? null : v))} color={spec.color} unit="steps" fmt={(v) => fmtNum(v)} testID="metric-day-chart" />
                )}
                {!ok && <Text style={{ fontSize: 13, color: colors.muted, textAlign: 'center', paddingVertical: 16 }}>Hour-by-hour detail is kept for today and the last 7 days.</Text>}
              </HCard>
            </>
          );
        })()}

        {hasTrend && (
          <>
            <RangeTabs<RangeId> value={range} onChange={setRange} options={RANGE_OPTIONS} />
            <HCard style={{ gap: 12 }}>
              <TrendChart key={range} data={points} kind={LINE.includes(id) ? 'line' : 'bar'} color={spec.color} goal={goal} band={band} format={(v) => fmtNum(v, dec)} unit={unit ? ` ${unit}` : ''} />
              {stats && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Box label={tr('Lowest')} value={fmtNum(stats.min, dec)} />
                  <Box label={tr('Average')} value={fmtNum(stats.avg, dec)} />
                  <Box label={tr('Highest')} value={fmtNum(stats.max, dec)} />
                </View>
              )}
            </HCard>
          </>
        )}

        {id === 'bp' && !!ctx.bp?.length && (
          <>
            <RangeTabs<RangeId> value={range} onChange={setRange} options={RANGE_OPTIONS} />
            <BpHistory readings={ctx.bp} sel={sel} range={range} />
          </>
        )}

        {!!OVERVIEW[id] && <Btn title={OVERVIEW[id].label} variant="outline" onPress={() => router.push(OVERVIEW[id].to)} testID="metric-overview" />}

        {!!spec.legend?.length && !spec.noData && (
          <>
            <HTitle title={spec.legendNote ?? tr('Details')} />
            <HCard style={{ gap: 10 }}>
              {spec.legend.map((l) => <LegendRow key={l.l} color={l.c} label={l.l} value={l.v ?? ''} />)}
            </HCard>
          </>
        )}

        {spec.noData && id === 'bp' && <Text style={{ color: colors.muted, textAlign: 'center' }}>Measure your blood pressure in Fitness band to see it here.</Text>}
        {spec.noData && !hasTrend && id !== 'bp' && <Text style={{ color: colors.muted, textAlign: 'center' }}>Your devices do not send this reading yet.</Text>}
        {!!ABOUT[id] && <Text style={{ fontSize: 13, color: colors.muted }}>{ABOUT[id]}</Text>}
        {id === 'bp' ? <BpNotice /> : <Text style={{ fontSize: 12, color: colors.faint, textAlign: 'center' }}>Not a medical device. Talk to a doctor about concerns.</Text>}
    </>
  );

  // O estresse tem tela própria (leituras do dia); a estimativa por dias vira uma aba dela
  if (id === 'stress' && hasStress()) return <StressDetail estimate={body} />;
  return (
    <Screen>
      <Header title={tr(def.label)} />
      <ScrollView testID={`health-metric-${id}`} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {body}
      </ScrollView>
    </Screen>
  );
}
