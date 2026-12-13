import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { fmtNum, touchX, useTimeZoom, ZoomArea, ZoomReset } from './kit';
import { colors, PlainText, Text, tr } from './host';
import type { useHealth } from './health';
import { SLOT_MIN, stateOf, STRESS_STATES, stressSummary } from './core/stress';
import { useStress } from './stressData';

/** Estresse do dia, 00 a 24 h: uma barra por leitura (30 min) na cor do estado, linhas dos limites (30, 60, 80),
 * toque mostra o valor e a hora; abaixo, o tempo em cada estado. */
export function StressToday({ h }: { h: ReturnType<typeof useHealth> }) {
  const stress = useStress(h.isSample);
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const z = useTimeZoom(0, 48, w, 2); // vagas de 30 min; pinça até 1 hora na tela
  const day = stress.days.find((d) => d.date === h.selDate);
  const s = day ? stressSummary(day.values) : undefined;
  if (!day || !s?.count) return <Text style={{ fontSize: 12, color: colors.muted }}>No stress readings from your device on this day yet.</Text>;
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
        <ZoomArea handlers={z.handlers} testID="stress-day" style={{ flex: 1, height: H, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}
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
        </ZoomArea>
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

