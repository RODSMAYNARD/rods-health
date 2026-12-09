import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Delta, DayChart, PeriodChart, touchX, useTimeZoom, ZoomReset, fmtNum, HCard, HealthNotice, HTitle, MC, RANGE_OPTIONS, RangeTabs, TrendChart, type IconName, type RangeId, type TrendPoint } from '../kit';
import { Header, PlainText, Screen, Text } from '../host';
import { dayKey, fmtClock, todayKey, useHealth, type DayHealth } from '../health';
import { colors, locale, routes, tr } from '../host';
import { MockBand } from '../mock';
import { stressCol, stressName, stressOf } from '../catalog';
import { SLOT_MIN, stateOf, STRESS_STATES, stressSummary } from '../core/stress';
import Svg, { Line, Rect } from 'react-native-svg';
import { useStress } from '../stressData';
import { useNightHrv } from '../nightData';

/**
 * Detalhe de UMA métrica (Rod, 2026-12-09: como Apple Saúde, Garmin e Fitbit, cada widget abre a sua tela).
 * Modelo único: valor do dia + status, abas de período, gráfico com a faixa típica, média/mín./máx. vs período anterior,
 * "o que é" e atalhos para as métricas vizinhas. Cada métrica é só uma entrada em METRICS.
 */

/** watch = média diária do estresse medido pelo relógio (quando houver, ela substitui a nossa estimativa). */
type Ctx = { days: DayHealth[]; watch?: Map<string, number>; today?: { date: string; avg?: number } };
type Status = { text: string; color: string };
type Metric = {
  title: string; icon: IconName; color: string; unit: string; dec?: number;
  /** true = subir é bom; false = descer é bom; undefined = neutro (seta sem cor). */
  better?: boolean;
  /** Faixa típica = média de 30 dias ± esta fração. */
  band?: number;
  value: (d: DayHealth, c: Ctx) => number | undefined;
  status?: (v: number, avg?: number) => Status | undefined;
  about: string[];
  related: string[];
  extra?: (c: { h: ReturnType<typeof useHealth>; range: RangeId }) => ReactNode;
  /** true = o bloco extra vem logo abaixo do topo (ex.: a curva de hoje na Frequência). */
  extraTop?: boolean;
  /** true = medida de vez em quando: liga os pontos e abre em 90 dias. */
  sparse?: boolean;
  /** Escala fixa do gráfico do período (ex.: estresse 0 a 100). */
  domain?: [number, number];
  /** true = o número grande é a média do dia (escreve "média do dia" ao lado). */
  avgLabel?: boolean;
};

const isNum = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : undefined);
const shiftKey = (k: string, n: number) => { const d = new Date(`${k}T12:00:00`); d.setDate(d.getDate() + n); return dayKey(d); };
const shortDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
const dayLabel = (k: string) => (k === todayKey() ? tr('Today') : k === shiftKey(todayKey(), -1) ? tr('Yesterday') : shortDate(k));

/** Status pela faixa típica (média ± fração): dentro, acima ou abaixo do seu normal. */
const vsNormal = (frac: number, better?: boolean) => (v: number, avg?: number): Status | undefined => {
  if (avg == null) return undefined;
  const hi = v > avg * (1 + frac), lo = v < avg * (1 - frac);
  if (!hi && !lo) return { text: tr('Within your normal range'), color: '#22C55E' };
  const good = better == null ? undefined : hi === better;
  return { text: tr(hi ? 'Above your normal' : 'Below your normal'), color: good == null ? colors.text : good ? '#22C55E' : '#F59E0B' };
};
const VO2_BANDS = [{ l: 'Low', c: '#FF453A' }, { l: 'Below average', c: '#FF9F0A' }, { l: 'Average', c: '#FFD60A' }, { l: 'Good', c: '#30D158' }, { l: 'Excellent', c: '#0A84FF' }];
const vo2Band = (v: number) => (v < 35 ? 0 : v < 42 ? 1 : v < 50 ? 2 : v <= 55 ? 3 : 4);

export const METRICS: Record<string, Metric> = {
  hrv: {
    title: 'HRV', icon: 'pulse', color: MC.hrv, unit: 'ms', better: true, band: 0.15,
    value: (d) => d.hrv, status: vsNormal(0.15, true),
    about: ['Heart rate variability is the small change in time between heartbeats, measured while you sleep.', 'Higher than your usual often means you recovered well. Compare only with yourself: iPhone measures SDNN and Android RMSSD.'],
    related: ['rhr', 'stress', 'hr'],
    extraTop: true,
    extra: ({ h }) => <HrvNight h={h} />,
  },
  rhr: {
    title: 'Resting HR', icon: 'heart', color: MC.heart, unit: 'bpm', better: false, band: 0.05,
    value: (d) => d.restingHr, status: vsNormal(0.05, false),
    about: ['Your heart rate while fully at rest.', 'A lower trend usually comes with better fitness. A jump of several beats can mean stress, illness or a hard training day.'],
    related: ['hrv', 'hr', 'stress'],
  },
  hr: {
    title: 'Heart rate', icon: 'heart', color: MC.heart, unit: 'bpm', avgLabel: true,
    // Hoje: a média da mesma curva do gráfico (para o número de cima bater com a linha tracejada)
    value: (d, c) => (c.today?.date === d.date && c.today.avg != null ? Math.round(c.today.avg) : d.avgHr),
    about: ['Your average heart rate across the day.', 'It rises with activity, heat, caffeine and stress, so look at the trend, not one day.'],
    related: ['rhr', 'hrv', 'vo2'],
    extraTop: true,
    extra: ({ h }) => {
      const pts = h.selDate === todayKey() && h.today?.date === todayKey() ? h.today.hr : [];
      if (pts.length < 2) return null;
      const last = pts[pts.length - 1];
      return (
        <>
          <DayChart points={pts.map((p) => ({ t: p.t, v: p.bpm }))} color={MC.heart} unit="bpm" />
          <PlainText style={{ fontSize: 12, color: colors.muted }}>{tr('Latest')} {fmtNum(last.bpm)} bpm · {fmtClock(last.t)}</PlainText>
        </>
      );
    },
  },
  vo2: {
    title: 'VO₂ max', icon: 'speedometer', color: MC.vo2, unit: 'ml/kg/min', dec: 1, better: true, sparse: true, extraTop: true,
    extra: ({ h }) => { const d = [...h.days].reverse().find((x) => x.date <= h.selDate && x.vo2max != null); return d?.vo2max != null ? <Vo2Scale v={d.vo2max} /> : null; },
    value: (d) => d.vo2max, status: (v) => ({ text: tr(VO2_BANDS[vo2Band(v)].l), color: VO2_BANDS[vo2Band(v)].c }),
    about: ['VO₂ max is how much oxygen your body can use during hard exercise. It is the usual measure of cardio fitness.', 'The bands are a rough guide and vary by age and sex.'],
    related: ['rhr', 'hr', 'hrv'],
  },
  stress: {
    title: 'Stress', icon: 'happy-outline', color: '#22C55E', unit: '', better: false, domain: [0, 100],
    value: (d, c) => (c.watch ? c.watch.get(d.date) : stressOf(c.days, d)),
    status: (v) => ({ text: tr(stressName(v)), color: stressCol(v) }),
    about: ['Our own score from 0 to 100, not a medical measure.', 'How we calculate it: your HRV and resting heart rate of the day against your average of the 14 days before. Lower HRV and higher resting heart rate push the score up.'],
    related: ['hrv', 'rhr', 'hr'],

  },
};

/** VFC da noite (deitar → acordar): as leituras do relógio com a hora, no mesmo gráfico da FC de hoje. */
function HrvNight({ h }: { h: ReturnType<typeof useHealth> }) {
  const night = [...h.days].reverse().find((d) => d.date <= h.selDate && d.bedtime != null && d.wakeTime != null);
  const a = night?.bedtime, b = night?.wakeTime;
  const s = useNightHrv(a, b, h.isSample);
  if (a == null || b == null) return null;
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{tr('Last night')} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {clock(a)} – {clock(b)}</PlainText></PlainText>
      {s === undefined ? <Text style={{ fontSize: 12, color: colors.muted }}>Loading…</Text>
        : s && s.points.length > 1 ? <DayChart points={s.points} color={MC.hrv} unit="ms" span={[a, b]} resetLabel="Show whole night" />
        : <Text style={{ fontSize: 12, color: colors.muted }}>Your watch didn't send HRV readings for this night, only the daily value.</Text>}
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

/** Estresse do dia, 00 a 24 h: uma barra por leitura (30 min) na cor do estado, linhas dos limites (30, 60, 80),
 * toque mostra o valor e a hora; abaixo, o tempo em cada estado. */
function StressToday({ h }: { h: ReturnType<typeof useHealth> }) {
  const stress = useStress(h.isSample);
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const z = useTimeZoom(0, 48, w, 2); // vagas de 30 min; pinça até 1 hora na tela
  const day = stress.days.find((d) => d.date === h.selDate);
  const s = day ? stressSummary(day.values) : undefined;
  if (!day || !s?.count) return <Text style={{ fontSize: 12, color: colors.muted }}>No stress readings from your watch on this day yet.</Text>;
  const H = 150, AX = 30, n = 24 * 60 / SLOT_MIN, span = z.vb - z.va, bw = w / Math.max(1e-6, span);
  const sx = (i: number) => (i - z.va) * bw;
  const stepH = [1, 2, 3, 6].find((s) => w <= 0 || w / ((span / 2) / s) >= 48) ?? 6;
  const hTicks: number[] = []; for (let hr = Math.ceil(z.va / 2 / stepH) * stepH; hr <= z.vb / 2 + 1e-6; hr += stepH) hTicks.push(hr);
  const Y = (v: number) => H - (v / 100) * H;
  const clock = (slot: number) => `${String(Math.floor((slot * SLOT_MIN) / 60)).padStart(2, '0')}:${String((slot * SLOT_MIN) % 60).padStart(2, '0')}`;
  const total = s.minutes.reduce((a, b) => a + b, 0);
  const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`);
  const pv = pick != null ? day.values[pick] : undefined, ps = pv != null ? stateOf(pv) : undefined;
  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
      {z.view && <ZoomReset text={`${clock(Math.floor(z.va))} – ${clock(Math.ceil(z.vb))} · ${tr('Show whole day')}`} onPress={z.reset} />}
      <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text, minHeight: 18 }}>
        {ps != null ? <>{fmtNum(pv)} <PlainText style={{ color: STRESS_STATES[ps].color }}>{tr(STRESS_STATES[ps].label)}</PlainText><PlainText style={{ fontWeight: '400', color: colors.muted }}> · {clock(pick!)}–{clock(pick! + 1)}</PlainText></>
          : <>{tr('Through the day')}{s.last ? <PlainText style={{ fontWeight: '400', color: colors.muted }}> · {tr('Latest')} {fmtNum(s.last.value)} · {clock(s.last.slot)}</PlainText> : null}</>}
      </PlainText>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: AX, height: H }}>
          {[0, 30, 60, 80, 100].map((v) => <PlainText key={v} style={{ position: 'absolute', right: 6, top: Y(v) - 7, fontSize: 11, lineHeight: 14, color: colors.muted, fontVariant: ['tabular-nums'] }}>{v}</PlainText>)}
        </View>
        <Pressable {...z.handlers} testID="stress-day" style={{ flex: 1, height: H, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}
          onPress={(e) => { if (!w) return; const i = Math.max(0, Math.min(n - 1, Math.floor(z.va + touchX(e) / bw))); setPick(pick === i || !(day.values[i] > 0) ? null : i); }}>
          {w > 0 && (
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={w} height={H}>
                {[30, 60, 80, 100].map((v) => <Line key={v} x1={0} x2={w} y1={Y(v)} y2={Y(v)} stroke={colors.border} strokeWidth={1} />)}
                {hTicks.map((hr) => <Line key={hr} x1={sx(hr * 2)} x2={sx(hr * 2)} y1={0} y2={H} stroke={colors.border} strokeWidth={1} />)}
                {day.values.map((v, i) => {
                  const st = stateOf(v);
                  if (st == null) return null;
                  return <Rect key={i} x={sx(i) + 0.5} y={Y(v)} width={Math.max(1, bw - 1)} height={H - Y(v)} rx={1.5} fill={STRESS_STATES[st].color} opacity={pick == null || pick === i ? 1 : 0.35} />;
                })}
                <Line x1={0} x2={w} y1={H} y2={H} stroke={colors.border} strokeWidth={1} />
              </Svg>
            </View>
          )}
        </Pressable>
      </View>
      <View style={{ height: 14, marginLeft: AX }}>
        {w > 0 && hTicks.map((hr) => (
          <PlainText key={hr} style={{ position: 'absolute', left: Math.max(0, Math.min(w - 36, sx(hr * 2) - 18)), width: 36, textAlign: 'center', fontSize: 11, color: colors.muted }}>{String(hr).padStart(2, '0')}:00</PlainText>
        ))}
      </View>
      <View testID="stress-states" style={{ gap: 6 }}>
        {STRESS_STATES.map((x, i) => (
          <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: x.color }} />
            <Text numberOfLines={1} style={{ width: 120, fontSize: 13, color: colors.text }}>{x.label}</Text>
            <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border }}>
              <View style={{ width: `${total ? (s.minutes[i] / total) * 100 : 0}%`, height: 6, borderRadius: 3, backgroundColor: x.color }} />
            </View>
            <PlainText style={{ width: 62, textAlign: 'right', fontSize: 13, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{dur(s.minutes[i])}</PlainText>
          </View>
        ))}
      </View>
    </View>
  );
}

function BigNum({ value, unit }: { value: string; unit?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
      <PlainText numberOfLines={1} style={{ fontSize: 34, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</PlainText>
      {!!unit && <Text numberOfLines={1} style={{ fontSize: 14, color: colors.muted }}>{unit}</Text>}
    </View>
  );
}

function Stat({ label, value, unit }: { label: string; value?: string; unit: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <PlainText numberOfLines={1} style={{ fontSize: 18, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{value ?? '–'}</PlainText>
        {!!value && !!unit && <Text style={{ fontSize: 11, color: colors.muted }}>{unit}</Text>}
      </View>
    </View>
  );
}

export default function MetricDetail() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id === 'stress' ? <StressMetric /> : <Detail id={id && METRICS[id] ? id : 'hrv'} />;
}

/** Estresse: a leitura do relógio vence; a nossa estimativa só aparece quando o relógio não mede (Rod, 2026-12-09). */
function StressMetric() {
  const h = useHealth();
  const stress = useStress(h.isSample);
  const watch = new Map<string, number>();
  stress.days.forEach((d) => { const a = stressSummary(d.values).avg; if (a != null) watch.set(d.date, Math.round(a)); });
  return <Detail id="stress" watch={watch.size ? watch : undefined} />;
}

function Detail({ id, watch }: { id: string; watch?: Map<string, number> }) {
  const base = METRICS[id];
  const m: Metric = id === 'stress' && watch
    ? { ...base, status: (v) => { const i = stateOf(v); return i == null ? undefined : { text: tr(STRESS_STATES[i].label), color: STRESS_STATES[i].color }; },
        extraTop: true, avgLabel: true, extra: ({ h }) => <StressToday h={h} />,
        about: ['Measured by your watch through the day, from 1 to 100. The number here is the daily average.', 'It reads your heart rhythm while you are still: rest, a calm walk or breathing exercises bring it down.'] }
    : base;
  const h = useHealth();
  const [range, setRange] = useState<RangeId>(base.sparse ? '90' : '30');
  const tb = h.today?.hr.map((p) => p.bpm) ?? [];
  const c: Ctx = { days: h.days, watch, today: h.today ? { date: h.today.date, avg: mean(tb) } : undefined };
  const fmt = (v?: number) => (isNum(v) ? fmtNum(v, m.dec ?? 0) : undefined);
  const rd = (x: number) => { const k = 10 ** (m.dec ?? 0); return Math.round(x * k) / k; };
  const val = (d?: DayHealth) => (d ? m.value(d, c) : undefined);

  // Valor do dia escolhido na Hoje (ou a leitura mais recente até ele)
  const ref = h.selDate;
  const latest = [...h.days].reverse().find((d) => d.date <= ref && isNum(val(d)));
  const v = val(latest);
  const prior30 = latest ? h.days.filter((d) => d.date < latest.date && d.date >= shiftKey(latest.date, -30)).map(val).filter(isNum) : [];
  const avg30 = prior30.length >= 3 ? mean(prior30) : undefined;
  const st = isNum(v) ? m.status?.(v, avg30) : undefined;

  // Período e período anterior (mesmo tamanho)
  const n = Number(range);
  const keys = Array.from({ length: n }, (_, i) => shiftKey(ref, -(n - 1 - i)));
  const byDate = new Map(h.days.map((d) => [d.date, d] as const));
  const data: TrendPoint[] = keys.map((k) => ({ label: shortDate(k), value: val(byDate.get(k)) }));
  const xs = data.map((p) => p.value).filter(isNum);
  const prev = Array.from({ length: n }, (_, i) => val(byDate.get(shiftKey(ref, -(2 * n - 1 - i))))).filter(isNum);
  const pAvg = mean(xs), prevAvg = mean(prev);
  const band = m.band && avg30 != null && prior30.length >= 5 ? ([Math.round(avg30 * (1 - m.band)), Math.round(avg30 * (1 + m.band))] as [number, number]) : undefined;

  return (
    <Screen>
      <Header title={m.title} />
      <ScrollView testID={`health-metric-${id}`} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {(h.isSample || !h.hasData) && <HealthNotice isSample={h.isSample} onPress={() => router.push(routes.integrations)} />}

        <HCard>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name={m.icon} size={16} color={m.color} />
            <PlainText numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '700', color: m.color }}>{tr(m.title)}</PlainText>
            {latest && <PlainText style={{ fontSize: 12, color: colors.muted }}>{id === 'stress' ? `${tr(watch ? 'From your watch' : 'Our estimate')} · ` : ''}{dayLabel(latest.date)}</PlainText>}
          </View>
          {st && <PlainText testID="metric-status" style={{ fontSize: 20, fontWeight: '800', color: st.color }}>{st.text}</PlainText>}
          <BigNum value={fmt(v) ?? '–'} unit={isNum(v) ? (m.avgLabel ? (m.unit ? `${m.unit} · ${tr('daily avg')}` : tr('daily avg')) : m.unit) : undefined} />
          {isNum(v) && avg30 != null && rd(v - avg30) !== 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Delta diff={rd(v - avg30)} unit={m.unit ? ` ${m.unit}` : ''} higherIsBetter={m.better ?? true} digits={m.dec ?? 0} />
              <Text style={{ fontSize: 12, color: colors.muted }}>vs 30-day avg</Text>
            </View>
          )}
          {!isNum(v) && <Text style={{ color: colors.muted }}>No data from your watch yet.</Text>}
          {m.extraTop && m.extra?.({ h, range })}
        </HCard>

        <RangeTabs<RangeId> value={range} onChange={setRange} options={RANGE_OPTIONS} />
        <HCard>
          <PeriodChart key={`${id}-${range}`} data={data} color={m.color} band={band} unit={m.unit} dec={m.dec} connect={m.sparse} domain={m.domain} />
          <View style={{ flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
            <Stat label="Average" value={fmt(pAvg)} unit={m.unit} />
            <Stat label="Min" value={xs.length ? fmt(Math.min(...xs)) : undefined} unit={m.unit} />
            <Stat label="Max" value={xs.length ? fmt(Math.max(...xs)) : undefined} unit={m.unit} />
          </View>
          {pAvg != null && prevAvg != null && rd(pAvg - prevAvg) !== 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Delta diff={rd(pAvg - prevAvg)} unit={m.unit ? ` ${m.unit}` : ''} higherIsBetter={m.better ?? true} digits={m.dec ?? 0} />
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

        <HTitle title="Related" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {m.related.map((r) => (
            <Pressable key={r} testID={`metric-related-${r}`} onPress={() => router.replace({ pathname: '/health/metric', params: { id: r } } as never)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.card }}>
              <Ionicons name={METRICS[r].icon} size={14} color={METRICS[r].color} />
              <PlainText style={{ fontSize: 13, color: colors.text }}>{tr(METRICS[r].title)}</PlainText>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}
