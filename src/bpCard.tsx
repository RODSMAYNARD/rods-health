/** Pressão arterial na tela Corpo: última medição, sistólica e diastólica no período e as últimas medições. */
import { useEffect, useState } from 'react';
import { readAllBp } from './bpData';
import { sampleBp } from './catalog';
import { bpByDay, rangeKeys } from './core/metrics';
import { View } from 'react-native';
import { PROVIDER, PROVIDER_NAME, readsBloodPressure } from './health';
import { canMeasureBp, colors, locale, PlainText, Text, tr, withApp, type BpReading } from './host';
import { MC, fmtNum, HCard, HTitle, LegendRow, TrendChart, type RangeId } from './kit';

/** Aviso exigido pelas lojas onde a pressão aparece (mesma frase da tela da pulseira). */
export function BpNotice() {
  const text = 'Blood pressure from the band is only an estimate. Reps is not a medical device and does not diagnose or treat. Talk to a doctor, and do not change any medication because of these readings.';
  return <PlainText testID="bp-notice" style={{ fontSize: 13, color: colors.muted }}>{withApp(text)}</PlainText>;
}

const SYS = MC.bpSys, DIA = MC.bpDia;
const shortDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
const when = (at: number) => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function BpCard({ isSample, sel, range }: { isSample: boolean; sel?: string; range?: RangeId }) {
  const [list, setList] = useState<BpReading[]>([]);
  useEffect(() => {
    let on = true;
    readAllBp().then((r) => { if (on) setList(isSample && !r.length ? sampleBp() : r); });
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
        <Text style={{ fontSize: 13, color: colors.muted }}>{last ? `${when(last.at)}${last.source ? ` · ${last.source}` : ''}` : ''}</Text>
        {!last && <BpEmpty sourceNames={[]} />}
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

/**
 * Sem medição: explica POR QUE não há pressão, conforme o app (Rod, 2026-12-12: o ProteinWay mandava "meça em Pulseira",
 * uma tela que ele não tem). Com pulseira do app: botão de medir agora. Sem pulseira: de onde a pressão poderia vir.
 */
export function BpEmpty({ sourceNames }: { sourceNames: string[] }) {
  const muted = { fontSize: 13, lineHeight: 19, color: colors.muted } as const;
  if (canMeasureBp()) return <Text style={muted}>Tap Measure now with your band on your wrist, or wait for the hourly reading.</Text>;
  if (!readsBloodPressure()) {
    return <PlainText testID="bp-empty" style={muted}>{withApp("Reps doesn't read blood pressure yet.")}{PROVIDER ? ` ${tr('This version of the app does not ask for it in')} ${PROVIDER_NAME}.` : ''}</PlainText>;
  }
  return (
    <PlainText testID="bp-empty" style={muted}>
      {tr('No blood pressure reached')} {PROVIDER_NAME}.{sourceNames.length ? ` ${tr('Connected sources')}: ${sourceNames.join(', ')}.` : ''} {tr("If your device measures it, turn on blood pressure sharing in its app.")}
    </PlainText>
  );
}
