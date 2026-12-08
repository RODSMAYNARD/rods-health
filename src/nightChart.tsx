/** Hipnograma da noite com FC e SpO2 reais por cima (um por vez) e os batimentos da noite em números. */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';
import { GAP_MS, lines, nearest, sampleNight, summarizeSpo2, type Point, type Series } from './core/night';
import { downsample, eachPoint, summarizeWorkoutHr } from './core/hr';
import type { SleepSeg } from './core/types';
import { intervalSpo2, workoutHeartRate } from './health';
import { colors, radius, Text, tr } from './host';
import { fmtNum, STAGE_COLOR, STAGE_LABEL, type IconName } from './kit';

export type NightSignals = { hr: Series | null; spo2: Series | null };
type Overlay = 'hr' | 'spo2';

const HR_COLOR = '#EF4444';
const O2_COLOR = '#14B8A6';
const ROW: Record<SleepSeg['s'], number> = { awake: 0, rem: 1, light: 2, deep: 3 };
const LABEL_W = 56;
const AXIS_W = 30;

/** Batimentos em médias de 5 min para a linha; média, mínima e máxima das leituras originais. */
function hrSeries(points: { t: number; bpm: number }[], a: number, b: number): Series | null {
  const s = summarizeWorkoutHr(points, a, b);
  if (!s) return null;
  const line = downsample(eachPoint(s.points), 5).map((p) => ({ t: Math.max(a, p.t), v: p.bpm }));
  return { avg: s.avg, min: s.min, max: s.max, points: line };
}

/** Lê os sinais do intervalo deitar → acordar. undefined = carregando. */
export function useNightSignals(a: number | undefined, b: number | undefined, isSample: boolean): NightSignals | undefined {
  const [state, setState] = useState<{ key: string; data: NightSignals }>();
  const key = `${a}-${b}-${isSample}`;
  useEffect(() => {
    if (a == null || b == null || b <= a) return;
    let alive = true;
    const done = (data: NightSignals) => { if (alive) setState({ key, data }); };
    if (isSample) {
      const s = sampleNight(a, b);
      done({ hr: hrSeries(s.hr.map((p) => ({ t: p.t, bpm: p.v })), a, b), spo2: summarizeSpo2(s.spo2, a, b) });
    } else {
      Promise.all([workoutHeartRate(a, b), intervalSpo2(a, b)])
        .then(([hr, spo2]) => done({ hr: hr && hrSeries(hr.points, a, b), spo2 }))
        .catch(() => done({ hr: null, spo2: null }));
    }
    return () => { alive = false; };
  }, [a, b, isSample, key]);
  return state?.key === key ? state.data : undefined;
}

const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
const touchX = (e: { nativeEvent: unknown }) => {
  const n = e.nativeEvent as { locationX?: number; offsetX?: number };
  return n.locationX ?? n.offsetX ?? 0;
};

function Chip({ on, color, icon, label, onPress, testID }: { on: boolean; color: string; icon: IconName; label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: on ? color : colors.border, backgroundColor: on ? `${color}22` : 'transparent' }}>
      <Ionicons name={icon} size={16} color={color} />
      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

export function NightChart({ segs, signals, height = 168 }: { segs: SleepSeg[]; signals?: NightSignals; height?: number }) {
  const [w, setW] = useState(0);
  const [on, setOn] = useState<Overlay | null>(null);
  const [at, setAt] = useState<number | null>(null);
  if (!segs.length) return null;
  const a = Math.min(...segs.map((s) => s.a)), b = Math.max(...segs.map((s) => s.b));
  const span = Math.max(1, b - a);
  const rowH = height / 4;
  const series = on ? signals?.[on] ?? null : null;
  // Eixo da direita: arredondado em dezenas (FC) ou de 5 em 5 até 100% (SpO2).
  const step = on === 'spo2' ? 5 : 10;
  const lo = series ? Math.floor((series.min - 2) / step) * step : 0;
  const hi = on === 'spo2' ? 100 : series ? Math.ceil((series.max + 2) / step) * step : 0;
  const color = on === 'spo2' ? O2_COLOR : HR_COLOR;
  const x = (t: number) => ((t - a) / span) * w;
  const y = (v: number) => height - 4 - ((v - lo) / Math.max(1, hi - lo)) * (height - 8);
  const sel = at == null ? undefined : segs.find((s) => at >= s.a && at <= s.b);
  const hit: Point | undefined = at != null && series ? nearest(series.points, at, GAP_MS[on!]) : undefined;
  const readout = hit ? (on === 'spo2' ? `${fmtNum(hit.v)}%` : `${fmtNum(hit.v)} bpm`) : '';

  return (
    <View>
      <View style={{ minHeight: 20, marginBottom: 4, marginLeft: LABEL_W }}>
        {sel ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID="night-readout">
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: STAGE_COLOR[sel.s] }} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{STAGE_LABEL[sel.s]}</Text>
            <Text style={{ fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{clock(sel.a)}–{clock(sel.b)}</Text>
            {!!readout && <Text style={{ fontSize: 12, fontWeight: '700', color }}>{clock(hit!.t)} · {readout}</Text>}
          </View>
        ) : <Text style={{ fontSize: 12, color: colors.faint }}>Tap the chart to see each stage</Text>}
      </View>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: LABEL_W, height }}>
          {(['awake', 'rem', 'light', 'deep'] as const).map((s) => (
            <View key={s} style={{ height: rowH, justifyContent: 'center' }}><Text numberOfLines={1} style={{ fontSize: 11, color: STAGE_COLOR[s] }}>{STAGE_LABEL[s]}</Text></View>
          ))}
        </View>
        <Pressable style={{ flex: 1, height }} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPress={(e) => { if (w) setAt(a + (Math.max(0, Math.min(w, touchX(e))) / w) * span); }} testID="hypnogram">
          {w > 0 && (
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={w} height={height}>
                {[0, 1, 2, 3].map((i) => <Rect key={i} x={0} y={i * rowH + 2} width={w} height={rowH - 4} rx={4} fill={colors.border} opacity={0.35} />)}
                {segs.map((s, i) => (
                  <Rect key={i} x={x(s.a)} y={ROW[s.s] * rowH + 8} width={Math.max(1.5, x(s.b) - x(s.a))} height={rowH - 16} rx={3} fill={STAGE_COLOR[s.s]} opacity={series ? 0.55 : 1} />
                ))}
                {on === 'hr' && series && <Line x1={0} x2={w} y1={y(series.avg)} y2={y(series.avg)} stroke={color} strokeWidth={1} strokeDasharray="6 4" />}
                {series && lines(series.points, GAP_MS[on!]).map((run, i) => run.length > 1
                  ? <Polyline key={i} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" points={run.map((p) => `${x(p.t)},${y(p.v)}`).join(' ')} />
                  : <Circle key={i} cx={x(run[0].t)} cy={y(run[0].v)} r={2} fill={color} />)}
                {on === 'spo2' && series?.points.map((p) => <Circle key={p.t} cx={x(p.t)} cy={y(p.v)} r={3} fill={color} />)}
                {at != null && <Line x1={x(at)} x2={x(at)} y1={0} y2={height} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="3 3" />}
                {hit && <Circle cx={x(hit.t)} cy={y(hit.v)} r={4} fill={color} />}
              </Svg>
            </View>
          )}
        </Pressable>
        <View style={{ width: series ? AXIS_W : 0, height, justifyContent: 'space-between', alignItems: 'flex-end' }}>
          {series && [hi, (hi + lo) / 2, lo].map((v, i) => <Text key={i} style={{ fontSize: 10, color: colors.muted, fontVariant: ['tabular-nums'] }}>{fmtNum(v, v % 1 ? 1 : 0)}</Text>)}
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6, marginLeft: LABEL_W, marginRight: series ? AXIS_W : 0 }}>
        <Text style={{ color: colors.muted, fontSize: 11 }}>{clock(a)}</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }}>{clock(a + span / 2)}</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }}>{clock(b)}</Text>
      </View>
      {signals && (signals.hr || signals.spo2) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
          {signals.hr && <Chip testID="hypno-hr" on={on === 'hr'} color={HR_COLOR} icon="heart-outline" label="Heart rate" onPress={() => setOn(on === 'hr' ? null : 'hr')} />}
          {signals.spo2 && <Chip testID="hypno-spo2" on={on === 'spo2'} color={O2_COLOR} icon="water-outline" label="SpO2" onPress={() => setOn(on === 'spo2' ? null : 'spo2')} />}
        </View>
      )}
    </View>
  );
}

/** Batimentos da noite (mínima, média, máxima) e o aviso do que não chegou. */
export function NightNumbers({ signals }: { signals?: NightSignals }) {
  if (!signals) return null;
  const { hr, spo2 } = signals;
  return (
    <View style={{ gap: 8 }}>
      {hr && (
        <View style={{ flexDirection: 'row', gap: 8 }} testID="night-hr">
          {([['Lowest', hr.min], ['Average', hr.avg], ['Highest', hr.max]] as const).map(([label, v]) => (
            <View key={label} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}>
              <Text numberOfLines={1} style={{ fontSize: 18, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtNum(v)} bpm</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 12, color: colors.muted }}>{tr(label)}</Text>
            </View>
          ))}
        </View>
      )}
      {!hr && <Text style={{ fontSize: 12, color: colors.muted }}>No heart rate readings for this night</Text>}
      {!spo2 && <Text style={{ fontSize: 12, color: colors.muted }}>No SpO2 readings for this night</Text>}
    </View>
  );
}
