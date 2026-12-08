/** Pressão arterial na visão geral de Corpo: última medição, toque abre o histórico. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';
import { sampleBp } from './catalog';
import { appName, colors, locale, PlainText, readBloodPressure, Text, tr, type BpReading } from './host';
import { fmtNum, HCard, HTitle } from './kit';

/** Aviso exigido pelas lojas onde a pressão aparece (mesma frase da tela da pulseira). */
export function BpNotice() {
  const text = 'Blood pressure from the band is only an estimate. Reps is not a medical device and does not diagnose or treat. Talk to a doctor, and do not change any medication because of these readings.';
  return <PlainText testID="bp-notice" style={{ fontSize: 13, color: colors.muted }}>{tr(text).replace('Reps', appName())}</PlainText>;
}

export function BpCard({ isSample }: { isSample: boolean }) {
  const [list, setList] = useState<BpReading[]>([]);
  useEffect(() => {
    let on = true;
    readBloodPressure().then((r) => { if (on) setList(isSample && !r.length ? sampleBp() : r); });
    return () => { on = false; };
  }, [isSample]);
  const last = list.reduce<BpReading | undefined>((a, r) => (!a || r.at > a.at ? r : a), undefined);
  return (
    <>
      <HTitle title="Blood pressure" />
      <Pressable onPress={() => router.push('/health/body?m=bp')} testID="body-bp">
        <HCard style={{ gap: 4 }}>
          <Text style={{ fontSize: 28, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{last ? `${fmtNum(last.systolic)}/${fmtNum(last.diastolic)} mmHg` : '–'}</Text>
          <Text style={{ fontSize: 13, color: colors.muted }}>{last ? new Date(last.at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Measure your blood pressure in Fitness band to see it here.'}</Text>
        </HCard>
      </Pressable>
      <BpNotice />
    </>
  );
}
