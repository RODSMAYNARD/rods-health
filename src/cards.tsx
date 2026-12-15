import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { locale, PlainText, Text, tr } from './host';
import { METRIC, type Ctx } from './catalog';
import { fmtSleep, readiness, readinessInfo, todayKey, useHealth, workoutHeartRate, type WorkoutHr } from './health';
import { useStress } from './stressData';
import { colors, radius } from './host';

const scoreColor = (s: number) => (s >= 75 ? colors.success : s >= 50 ? colors.warn : colors.danger);

function Metric({ icon, label, value, color }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string; color: string }) {
  return (
    // Cada métrica num cartãozinho próprio (pedido do Rodrigo, 2026-11-23), em grade 2×2: com 4 por linha o rótulo cortava ("FC rep…").
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 12 }}>
      <Ionicons name={icon} size={22} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
        <Text numberOfLines={2} style={{ fontSize: 12, lineHeight: 16, color: colors.muted }}>{label}</Text>
      </View>
    </View>
  );
}

/** Cartão "Recovery" (Início/H2): só aparece com relógio/pulseira conectado e dados de hoje. */
export function RecoveryCard({ style }: { style?: object }) {
  const h = useHealth();
  const stress = useStress(h.isSample);
  if (!h.hasData) return null;
  const r = readiness(h.days, undefined, h.goals.sleepMin);
  // Mesmos 4 primeiros cards da tela inicial da Saúde (Rod, 2026-12-10): Sono, Estresse, Frequência cardíaca, VFC,
  // com os mesmos números e cores (calculados pelos próprios cards da Saúde)
  const ctx = { days: h.days, today: h.today, goals: h.goals, sel: (h.days.find((d) => d.date === todayKey()) ?? h.days[h.days.length - 1])?.date ?? todayKey(), isToday: h.days.some((d) => d.date === todayKey()), units: { weight: 'kg', distance: 'km' },
    toDist: (m: number) => m / 1000, toWeight: (kg: number) => kg, stress: stress.days } as Ctx;
  const spec = (id: string) => { try { return METRIC(id)?.build(ctx); } catch { return undefined; } };
  const st = spec('stress'), hr = spec('heart');
  const col = (id: string) => METRIC(id)?.color ?? colors.primary;
  const tk = todayKey();
  // Sem dado de hoje, mostra o último dia com a data ao lado (nunca um dia velho como se fosse hoje)
  const today = h.days.find((d) => d.date === tk) ?? h.days[h.days.length - 1];
  if (!today) return null;
  const stale = today.date !== tk;
  const pend = readinessInfo(h.days, tk, h.goals.sleepMin).pending;
  const staleTxt = stale ? tr('No data for today · showing {d}').replace('{d}', new Date(`${today.date}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })) : undefined;
  return (
    <Pressable onPress={() => router.push('/health')} testID="recovery-card" style={[{ borderRadius: radius.lg, backgroundColor: colors.surface, padding: 16, gap: 14 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {r ? (
          <View style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 4, borderColor: scoreColor(r.score), alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{r.score}</Text>
          </View>
        ) : <Ionicons name="pulse" size={36} color={colors.primary} />}
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 12, color: colors.muted }}>{h.isSample ? 'Readiness · sample' : 'Readiness'}</Text>
          <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{r ? r.label : pend ? 'Building your baseline' : 'From your device'}</Text>
          {!!staleTxt && <PlainText testID="recovery-stale" numberOfLines={2} style={{ fontSize: 12, color: colors.warn }}>{staleTxt}</PlainText>}
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </View>
      {/* Sem leitura de verdade, o número não aparece (Rod, 14/12): nada de "–"; só os que têm valor, de 2 em 2 */}
      {(() => {
        const tiles = [
          today.sleepMin != null && <Metric key="sleep" icon="moon" label="Sleep" value={fmtSleep(today.sleepMin)} color={col('sleep')} />,
          // Só o número no valor; o estado vai no rótulo (em pt "19 · Relaxado" cortava). O rótulo quebra em 2 linhas se precisar.
          !!(st && !st.noData && st.value) && <Metric key="stress" icon="happy-outline" label={st!.status ? `${tr('Stress')} · ${st!.status.text}` : 'Stress'} value={st!.value} color={st!.color ?? col('stress')} />,
          !!(hr && !hr.noData && hr.value) && <Metric key="hr" icon="heart" label="Heart rate" value={`${hr!.value} bpm`} color={hr!.color ?? col('heart')} />,
          !!today.hrv && <Metric key="hrv" icon="pulse" label="HRV" value={`${today.hrv} ms`} color={col('hrv')} />,
        ].filter(Boolean);
        if (!tiles.length) return null;
        const rows = [];
        for (let i = 0; i < tiles.length; i += 2) rows.push(<View key={i} style={{ flexDirection: 'row', gap: 8 }}>{tiles.slice(i, i + 2)}</View>);
        return <View style={{ gap: 8 }}>{rows}</View>;
      })()}
    </Pressable>
  );
}

/** Batimentos do treino (detalhe do treino salvo): média, máxima e o gráfico. Some sem dados. */
export function WorkoutHeartRateCard({ startMs, durationSec }: { startMs: number; durationSec: number }) {
  const h = useHealth();
  const [hr, setHr] = useState<WorkoutHr | null>(null);
  useEffect(() => {
    let on = true;
    if (h.connected && durationSec > 0) workoutHeartRate(startMs, startMs + durationSec * 1000).then((x) => { if (on) setHr(x); });
    return () => { on = false; };
  }, [h.connected, startMs, durationSec]);
  if (!hr) return null;
  const W = 300, H = 70;
  const t0 = hr.points[0].t, t1 = hr.points[hr.points.length - 1].t || t0 + 1;
  const lo = hr.min - 5, hi = hr.max + 5;
  const pts = hr.points.map((p) => `${((p.t - t0) / Math.max(1, t1 - t0)) * W},${H - ((p.bpm - lo) / (hi - lo)) * H}`).join(' ');
  return (
    <View style={{ marginHorizontal: 16, marginTop: 8, borderRadius: radius.lg, backgroundColor: colors.surface, padding: 14, gap: 10 }} testID="workout-hr">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="heart" size={18} color={colors.danger} />
        <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>Heart rate</Text>
        <Text style={{ color: colors.muted, fontSize: 12 }}>bpm</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 24 }}>
        <View><Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{hr.avg}</Text><Text style={{ fontSize: 11, color: colors.muted }}>Average</Text></View>
        <View><Text style={{ fontSize: 20, fontWeight: '800', color: colors.danger }}>{hr.max}</Text><Text style={{ fontSize: 11, color: colors.muted }}>Max</Text></View>
        <View><Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{hr.min}</Text><Text style={{ fontSize: 11, color: colors.muted }}>Min</Text></View>
      </View>
      {hr.points.length > 1 && (
        <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <Polyline points={pts} fill="none" stroke={colors.danger} strokeWidth={2} strokeLinejoin="round" />
        </Svg>
      )}
    </View>
  );
}
