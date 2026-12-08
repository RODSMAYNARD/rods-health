/** Estresse medido pelo relógio, na tela Coração: o dia (00 a 24 h), o tempo em cada estado e a média por dia no período. */
import { View } from 'react-native';
import { rangeKeys } from './core/metrics';
import { rangeSummary, SLOT_MIN, stateOf, STRESS_STATES, stressSummary } from './core/stress';
import { useHealth } from './health';
import { colors, hasStress, locale, Text, tr } from './host';
import { DayLine, fmtNum, HCard, HTitle, LegendRow, TrendChart, type RangeId } from './kit';
import { useStress } from './stressData';

const dur = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
const shortDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

export function StressCard({ range }: { range: RangeId }) {
  const h = useHealth();
  const stress = useStress(h.isSample);
  if (!hasStress() && !h.isSample) return null;
  const sel = h.selDate;
  const day = stress.days.find((d) => d.date === sel);
  const s = day ? stressSummary(day.values) : undefined;
  const keys = rangeKeys(sel, Number(range));
  const per = rangeSummary(stress.days, keys);
  if (!s?.count && !per.days.some((d) => d.count > 0)) return null;

  const t0 = new Date(`${sel}T00:00:00`).getTime();
  const points = (day?.values ?? []).flatMap((v, i) => (v > 0 ? [{ t: t0 + i * SLOT_MIN * 60000, v }] : []));
  const st = s?.last ? stateOf(s.last.value) : undefined;
  const total = s ? s.minutes.reduce((a, b) => a + b, 0) : 0;

  return (
    <>
      <HTitle title="Stress" right={<Text style={{ fontSize: 13, color: colors.muted }}>From your watch</Text>} />
      <HCard>
        {!!s?.last && (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtNum(s.last.value)}</Text>
            {st != null && <Text style={{ fontSize: 14, fontWeight: '700', color: STRESS_STATES[st].color }}>{tr(STRESS_STATES[st].label)}</Text>}
            {s.avg != null && <Text style={{ fontSize: 13, color: colors.muted }}>{`${tr('Daily avg')} ${fmtNum(s.avg)}`}</Text>}
          </View>
        )}
        {points.length > 1 && <DayLine points={points} color={st != null ? STRESS_STATES[st].color : colors.primary} />}
        {!!s?.count && STRESS_STATES.map((x, i) => (
          <LegendRow key={x.label} color={x.color} label={tr(x.label)} value={dur(s.minutes[i])} frac={total ? s.minutes[i] / total : 0} />
        ))}
        <TrendChart key={range} data={per.days.map((d) => ({ label: shortDate(d.date), value: d.avg }))} kind="bar" color={colors.primary} format={(v) => fmtNum(v)} />
        <Text style={{ fontSize: 12, lineHeight: 17, color: colors.muted }}>Daily average stress from your watch, 0 to 100.</Text>
      </HCard>
    </>
  );
}
