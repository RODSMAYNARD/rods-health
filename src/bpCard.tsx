/** Pressão arterial na tela Corpo: última medição, sistólica e diastólica no período e as últimas medições. */
import { useEffect, useState } from 'react';
import { sampleBp } from './catalog';
import { bpByDay, rangeKeys } from './core/metrics';
import { appName, colors, locale, PlainText, readBloodPressure, Text, tr, type BpReading } from './host';
import { MC, fmtNum, HCard, HTitle, LegendRow, TrendChart, type RangeId } from './kit';

/** Aviso exigido pelas lojas onde a pressão aparece (mesma frase da tela da pulseira). */
export function BpNotice() {
  const text = 'Blood pressure from the band is only an estimate. Reps is not a medical device and does not diagnose or treat. Talk to a doctor, and do not change any medication because of these readings.';
  return <PlainText testID="bp-notice" style={{ fontSize: 13, color: colors.muted }}>{tr(text).replace('Reps', appName())}</PlainText>;
}

const SYS = MC.bpSys, DIA = MC.bpDia;
const shortDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
const when = (at: number) => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function BpCard({ isSample, sel, range }: { isSample: boolean; sel?: string; range?: RangeId }) {
  const [list, setList] = useState<BpReading[]>([]);
  useEffect(() => {
    let on = true;
    readBloodPressure().then((r) => { if (on) setList(isSample && !r.length ? sampleBp() : r); });
    return () => { on = false; };
  }, [isSample]);
  const sorted = [...list].sort((a, b) => b.at - a.at);
  const last = sorted[0];
  const days = sel && range ? bpByDay(list, rangeKeys(sel, Number(range))) : [];
  const hasTrend = days.filter((d) => d.systolic != null).length >= 2;
  return (
    <>
      <HTitle title="Blood pressure" />
      <HCard>
        <Text testID="body-bp" style={{ fontSize: 28, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{last ? `${fmtNum(last.systolic)}/${fmtNum(last.diastolic)} mmHg` : '–'}</Text>
        <Text style={{ fontSize: 13, color: colors.muted }}>{last ? when(last.at) : 'Measure your blood pressure in Fitness band to see it here.'}</Text>
        {hasTrend && (
          <>
            <Text style={{ fontSize: 13, fontWeight: '700', color: SYS }}>Systolic</Text>
            <TrendChart key={`s${range}`} data={days.map((d) => ({ label: shortDate(d.date), value: d.systolic }))} kind="line" color={SYS} format={(v) => fmtNum(v)} unit=" mmHg" />
            <Text style={{ fontSize: 13, fontWeight: '700', color: DIA }}>Diastolic</Text>
            <TrendChart key={`d${range}`} data={days.map((d) => ({ label: shortDate(d.date), value: d.diastolic }))} kind="line" color={DIA} format={(v) => fmtNum(v)} unit=" mmHg" />
          </>
        )}
        {sorted.length > 1 && sorted.slice(0, 5).map((r) => <LegendRow key={r.at} color={SYS} label={when(r.at)} value={`${fmtNum(r.systolic)}/${fmtNum(r.diastolic)} mmHg`} />)}
      </HCard>
      <BpNotice />
    </>
  );
}
