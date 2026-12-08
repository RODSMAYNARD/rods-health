/**
 * Detalhe do Estresse, no formato do Gadgetbridge: Dia (00 a 24 h, de 30 em 30 min), Semana e Mês, tempo em cada
 * estado, navegação por dia/semana/mês e ajustes do gráfico. A estimativa por dias fica numa aba separada.
 */
import { useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Svg, { Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { rangeKeys } from './core/metrics';
import { fmtMinutes, rangeSummary, slotTime, stateOf, STRESS_STATES, stressSummary, UNKNOWN_COLOR } from './core/stress';
import type { StressChart } from './core/types';
import { setSelDay, setStressChart, todayKey, useHealth } from './health';
import { colors, Header, IconButton, locale, PlainText, radius, Screen, Sheet, Text, Toggle, tr } from './host';
import { HCard, HTitle, LegendRow, RangeTabs, Ring } from './kit';
import { MockBand } from './mock';
import { useStress } from './stressData';

type Tab = 'day' | 'week' | 'month' | 'estimate';
const TABS: { id: Tab; label: string }[] = [{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'estimate', label: 'Estimate' }];

const at = (k: string) => new Date(`${k}T12:00:00`);
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = (k: string) => at(k).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });

function shift(k: string, unit: 'd' | 'w' | 'm', dir: 1 | -1) {
  const d = at(k);
  if (unit === 'm') d.setMonth(d.getMonth() + dir); else d.setDate(d.getDate() + dir * (unit === 'w' ? 7 : 1));
  const next = keyOf(d);
  return next > todayKey() ? todayKey() : next;
}

const Dot = ({ c }: { c: string }) => <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c }} />;

function Legend({ averages }: { averages: boolean }) {
  const items = [{ c: UNKNOWN_COLOR, l: 'Unknown' }, ...STRESS_STATES.map((s) => ({ c: s.color, l: s.label })), ...(averages ? [{ c: '#8A8A8E', l: 'Average stress' }] : [])];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14, rowGap: 6 }}>
      {items.map((x) => (
        <View key={x.l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Dot c={x.c} /><Text style={{ fontSize: 13, color: colors.muted }}>{x.l}</Text>
        </View>
      ))}
    </View>
  );
}

/** Os quatro cartões com o tempo em cada estado. */
function StateCards({ minutes, avg }: { minutes: number[]; avg?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {STRESS_STATES.map((s, i) => (
        <View key={s.label} testID={`stress-state-${i}`} style={{ flexGrow: 1, flexBasis: '45%', alignItems: 'center', gap: 2, paddingVertical: 14, borderRadius: radius.lg, borderWidth: 2, borderColor: s.color }}>
          <PlainText style={{ fontSize: 22, fontWeight: '700', color: colors.text }}>{fmtMinutes(minutes[i])}</PlainText>
          <Text style={{ fontSize: 13, color: colors.muted }}>{avg ? `${tr(s.label)} (${tr('daily average')})` : s.label}</Text>
        </View>
      ))}
    </View>
  );
}

const H = 230, LEFT = 30, TOP = 8, BOTTOM = 22;

/** O dia de 00:00 a 24:00: uma barra por leitura; tocar (ou arrastar) mostra a hora e o valor. */
function DayChart({ values, averages }: { values: number[]; averages: boolean }) {
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const plot = Math.max(0, w - LEFT - 14), ph = H - TOP - BOTTOM;
  const step = plot / 48, bw = Math.max(2, step * 0.55);
  const x = (slot: number) => LEFT + slot * step;
  const y = (v: number) => TOP + ph - (v / 100) * ph;
  const { avg } = stressSummary(values);
  const pick = (px: number) => {
    const target = (px - LEFT) / step;
    let best: number | null = null;
    values.forEach((v, i) => { if (v > 0 && (best == null || Math.abs(i - target) < Math.abs(best - target))) best = i; });
    setSel(best);
  };
  const value = sel != null ? values[sel] : undefined;
  const state = value ? stateOf(value) : undefined;
  return (
    <View
      testID="stress-day-chart" onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: H }}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => true}
      onResponderGrant={(e) => pick(e.nativeEvent.locationX)} onResponderMove={(e) => pick(e.nativeEvent.locationX)}
    >
      {w > 0 && (
        <View pointerEvents="none">
          <Svg width={w} height={H}>
            {[0, 20, 40, 60, 80, 100].map((v) => <Line key={v} x1={LEFT} x2={LEFT + plot} y1={y(v)} y2={y(v)} stroke={colors.border} strokeWidth={1} />)}
            {[0, 20, 40, 60, 80, 100].map((v) => <SvgText key={`t${v}`} x={LEFT - 6} y={y(v) + 4} fontSize={11} fill={colors.muted} textAnchor="end">{String(v)}</SvgText>)}
            {[0, 8, 16, 24, 32, 40, 48].map((s) => <Line key={`g${s}`} x1={x(s)} x2={x(s)} y1={TOP} y2={TOP + ph} stroke={colors.border} strokeWidth={1} />)}
            {[0, 8, 16, 24, 32, 40, 48].map((s) => <SvgText key={`h${s}`} x={x(s)} y={H - 6} fontSize={10} fill={colors.muted} textAnchor="middle">{slotTime(s % 48)}</SvgText>)}
            <Rect x={LEFT} y={TOP + ph - 4} width={plot} height={4} fill={UNKNOWN_COLOR} />
            {values.map((v, i) => (v > 0 ? <Rect key={i} x={x(i) + (step - bw) / 2} y={y(v)} width={bw} height={TOP + ph - y(v)} fill={STRESS_STATES[stateOf(v)!].color} /> : null))}
            {averages && avg != null && <Line x1={LEFT} x2={LEFT + plot} y1={y(avg)} y2={y(avg)} stroke="#8A8A8E" strokeWidth={2} strokeDasharray="7 5" />}
            {sel != null && value ? <Line x1={x(sel) + step / 2} x2={x(sel) + step / 2} y1={TOP} y2={TOP + ph} stroke={colors.muted} strokeWidth={1} strokeDasharray="4 4" /> : null}
          </Svg>
        </View>
      )}
      {sel != null && !!value && state != null && (
        <View pointerEvents="none" testID="stress-tooltip" style={{ position: 'absolute', top: TOP, left: Math.max(LEFT, Math.min(x(sel) - 150, w - 150)), width: 130, padding: 10, gap: 4, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
          <PlainText style={{ fontSize: 12, color: colors.muted }}>{slotTime(sel)}</PlainText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Dot c={STRESS_STATES[state].color} />
            <PlainText style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{`${value} (${tr(STRESS_STATES[state].label)})`}</PlainText>
          </View>
        </View>
      )}
    </View>
  );
}

/** Semana ou mês: cada dia empilha o tempo em cada estado (o resto é desconhecido) e a linha mostra a média. */
function RangeChart({ rows, averages }: { rows: ReturnType<typeof rangeSummary>['days']; averages: boolean }) {
  const [w, setW] = useState(0);
  const plot = Math.max(0, w - 66), ph = H - TOP - BOTTOM, step = plot / rows.length, bw = step * 0.7;
  const x = (i: number) => 36 + i * step + (step - bw) / 2;
  const hy = (min: number) => TOP + ph - (min / 1440) * ph;
  const label = (k: string, i: number) => (rows.length <= 7 ? at(k).toLocaleDateString(locale(), { weekday: 'short' }) : (rows.length - 1 - i) % 5 === 0 ? String(at(k).getDate()) : '');
  const line = rows.map((r, i) => (r.avg != null ? `${x(i) + bw / 2},${TOP + ph - (r.avg / 100) * ph}` : '')).filter(Boolean).join(' ');
  return (
    <View testID="stress-range-chart" onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: H }}>
      {w > 0 && (
        <Svg width={w} height={H}>
          {[0, 4, 8, 12, 16, 20, 24].map((h) => <SvgText key={h} x={30} y={hy(h * 60) + 4} fontSize={10} fill={colors.muted} textAnchor="end">{`${h}h`}</SvgText>)}
          {[0, 20, 40, 60, 80, 100].map((v) => <SvgText key={`r${v}`} x={w - 24} y={TOP + ph - (v / 100) * ph + 4} fontSize={10} fill={colors.muted}>{String(v)}</SvgText>)}
          {rows.map((r, i) => {
            let from = 0;
            return [
              <Rect key={`u${i}`} x={x(i)} y={TOP} width={bw} height={ph} rx={3} fill={UNKNOWN_COLOR} />,
              ...[3, 2, 1, 0].map((s) => {
                const top = from + r.minutes[s];
                const el = r.minutes[s] > 0 ? <Rect key={`s${i}-${s}`} x={x(i)} y={hy(top)} width={bw} height={hy(from) - hy(top)} fill={STRESS_STATES[s].color} /> : null;
                from = top;
                return el;
              }),
              <SvgText key={`d${i}`} x={x(i) + bw / 2} y={H - 6} fontSize={10} fill={colors.muted} textAnchor="middle">{label(r.date, i)}</SvgText>,
            ];
          })}
          {averages && !!line && <Polyline points={line} fill="none" stroke="#C8C8CC" strokeWidth={2} />}
        </Svg>
      )}
    </View>
  );
}

function DayNav({ sel }: { sel: string }) {
  const week = locale().toLowerCase().startsWith('pt') ? 'S' : 'W';
  const atEnd = sel >= todayKey();
  const btn = (unit: 'd' | 'w' | 'm', dir: 1 | -1) => {
    const letter = unit === 'd' ? 'D' : unit === 'w' ? week : 'M';
    const arrows = (dir < 0 ? '‹' : '›').repeat(unit === 'd' ? 1 : unit === 'w' ? 2 : 3);
    const off = dir > 0 && atEnd;
    return (
      <Pressable key={`${unit}${dir}`} testID={`stress-nav-${unit}${dir > 0 ? 'next' : 'prev'}`} disabled={off} onPress={() => setSelDay(shift(sel, unit, dir))} style={{ paddingHorizontal: 9, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.primary, opacity: off ? 0.35 : 1 }}>
        <PlainText style={{ fontSize: 12, fontWeight: '700', color: colors.onPrimary }}>{dir < 0 ? `${arrows} ${letter}` : `${letter} ${arrows}`}</PlainText>
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {btn('m', -1)}{btn('w', -1)}{btn('d', -1)}
      <PlainText testID="stress-date" numberOfLines={2} style={{ flex: 1, textAlign: 'center', fontSize: 13, color: colors.text }}>{longDate(sel)}</PlainText>
      {btn('d', 1)}{btn('w', 1)}{btn('m', 1)}
    </View>
  );
}

/** Calendário do mês: ponto nos dias que têm leitura. */
function Calendar({ sel, marked, onPick }: { sel: string; marked: Set<string>; onPick: (k: string) => void }) {
  const [month, setMonth] = useState(() => { const d = at(sel); d.setDate(1); return d; });
  const move = (n: number) => { const d = new Date(month); d.setMonth(d.getMonth() + n); setMonth(d); };
  const first = month.getDay(), count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(first).fill(0), ...Array.from({ length: count }, (_, i) => i + 1)];
  return (
    <View style={{ paddingHorizontal: 14, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton name="chevron-back" onPress={() => move(-1)} />
        <PlainText style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{month.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}</PlainText>
        <IconButton name="chevron-forward" onPress={() => move(1)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={{ width: '14.28%', height: 40 }} />;
          const k = keyOf(new Date(month.getFullYear(), month.getMonth(), day, 12));
          const future = k > todayKey();
          return (
            <Pressable key={k} disabled={future} onPress={() => onPick(k)} style={{ width: '14.28%', height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: k === sel ? colors.primary : 'transparent' }}>
              <PlainText style={{ fontSize: 14, color: k === sel ? colors.onPrimary : future ? colors.faint : colors.text }}>{day}</PlainText>
              <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: marked.has(k) ? (k === sel ? colors.onPrimary : colors.primary) : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function ChartSettings({ chart }: { chart: StressChart }) {
  const hidden = chart.hidden ?? [];
  const toggle = (id: 'week' | 'month' | 'estimate', show: boolean) => setStressChart({ hidden: show ? hidden.filter((x) => x !== id) : [...hidden, id] });
  return (
    <View style={{ gap: 8, paddingBottom: 8 }}>
      <Toggle label="Show averages on charts" value={chart.averages !== false} onChange={(v: boolean) => setStressChart({ averages: v })} />
      <Toggle label="Swipe left or right to change day" value={chart.swipe !== false} onChange={(v: boolean) => setStressChart({ swipe: v })} />
      <View style={{ paddingHorizontal: 14, gap: 6 }}>
        <Text style={{ fontSize: 13, color: colors.muted }}>Opens on</Text>
        <RangeTabs<'day' | 'week' | 'month'> value={chart.opens ?? 'day'} onChange={(v) => setStressChart({ opens: v })} options={[{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]} />
      </View>
      <Text style={{ paddingHorizontal: 14, fontSize: 13, color: colors.muted }}>Visible tabs</Text>
      <Toggle label="Week" value={!hidden.includes('week')} onChange={(v: boolean) => toggle('week', v)} />
      <Toggle label="Month" value={!hidden.includes('month')} onChange={(v: boolean) => toggle('month', v)} />
      <Toggle label="Estimate" subtitle="Our daily estimate from HRV and resting heart rate" value={!hidden.includes('estimate')} onChange={(v: boolean) => toggle('estimate', v)} />
    </View>
  );
}

export function StressDetail({ estimate }: { estimate: React.ReactNode }) {
  const h = useHealth();
  const stress = useStress(h.isSample);
  const chart: StressChart = h.stressChart ?? {};
  const averages = chart.averages !== false;
  const [picked, setTab] = useState<Tab | null>(null);
  const [sheet, setSheet] = useState<'settings' | 'calendar' | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const tabs = TABS.filter((t) => !chart.hidden?.includes(t.id as 'week'));
  const wanted = picked ?? chart.opens ?? 'day';
  const tab: Tab = tabs.some((t) => t.id === wanted) ? wanted : 'day';
  const sel = h.selDate;

  const values = stress.days.find((d) => d.date === sel)?.values ?? new Array<number>(48).fill(0);
  const day = stressSummary(values);
  const state = day.avg != null ? stateOf(day.avg) : undefined;
  const keys = rangeKeys(sel, tab === 'month' ? 30 : 7);
  const range = rangeSummary(stress.days, keys);

  return (
    <Screen>
      <Header
        title={tr('Stress')}
        right={(
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <IconButton name="refresh" testID="stress-refresh" color={stress.syncing ? colors.faint : colors.text} onPress={() => { if (!stress.syncing) void stress.refresh(); }} />
            <IconButton name="calendar-outline" testID="stress-calendar" onPress={() => setSheet('calendar')} />
            <IconButton name="settings-outline" testID="stress-settings" onPress={() => setSheet('settings')} />
          </View>
        )}
      />
      <ScrollView testID="health-metric-stress" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        <RangeTabs<Tab> value={tab} onChange={setTab} options={tabs} />
        {tab === 'estimate' ? estimate : (
          <>
            {h.isSample && <MockBand />}
            {stress.syncing && <Text style={{ textAlign: 'center', color: colors.muted }}>Reading your band…</Text>}
            {stress.failed && <Text style={{ textAlign: 'center', color: colors.muted }}>{"Couldn't read the band. Keep it close and try again."}</Text>}
            {tab === 'day' ? (
              <>
                <View
                  style={{ gap: 14 }}
                  onTouchStart={(e) => { touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }; }}
                  onTouchEnd={(e) => {
                    const from = touch.current;
                    if (!from || chart.swipe === false) return;
                    const dx = e.nativeEvent.pageX - from.x, dy = e.nativeEvent.pageY - from.y;
                    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) setSelDay(shift(sel, 'd', dx > 0 ? -1 : 1));
                  }}
                >
                  <View style={{ alignItems: 'center' }}>
                    <Ring value={(day.avg ?? 0) / 100} size={150} stroke={14} color={state != null ? STRESS_STATES[state].color : UNKNOWN_COLOR}>
                      <PlainText testID="metric-value" style={{ fontSize: 38, fontWeight: '800', color: colors.text }}>{day.avg ?? '–'}</PlainText>
                      <Text style={{ fontSize: 13, color: colors.muted }}>{state != null ? STRESS_STATES[state].label : 'No data'}</Text>
                    </Ring>
                  </View>
                  <StateCards minutes={day.minutes} />
                </View>
                <DayChart key={sel} values={values} averages={averages} />
                <Legend averages={averages} />
                {day.count === 0 && <Text style={{ textAlign: 'center', color: colors.muted }}>No stress readings for this day. Connect your band in Fitness band.</Text>}
                {!!day.last && <LegendRow color={STRESS_STATES[stateOf(day.last.value)!].color} label={`${tr('Last reading')}: ${slotTime(day.last.slot)}`} value={String(day.last.value)} />}
              </>
            ) : (
              <>
                <HTitle title={tr('Daily stress levels')} />
                <RangeChart rows={range.days} averages={averages} />
                <Legend averages={averages} />
                <StateCards minutes={range.minutes} avg />
              </>
            )}
            <DayNav sel={sel} />
            <HCard><Text style={{ fontSize: 13, color: colors.muted }}>Your band measures stress every 30 minutes; each reading counts as 30 minutes. Not a medical device.</Text></HCard>
          </>
        )}
      </ScrollView>
      <Sheet visible={sheet === 'calendar'} onClose={() => setSheet(null)} title={tr('Pick a day')}>
        {sheet === 'calendar' && <Calendar sel={sel} marked={new Set(stress.days.map((d) => d.date))} onPick={(k) => { setSelDay(k); setSheet(null); }} />}
      </Sheet>
      <Sheet visible={sheet === 'settings'} onClose={() => setSheet(null)} title={tr('Chart settings')}>
        <ChartSettings chart={chart} />
      </Sheet>
    </Screen>
  );
}
