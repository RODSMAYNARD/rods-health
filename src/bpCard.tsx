/** Pressão arterial na visão geral de Corpo: última medição, toque abre o histórico. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';
import { sampleBp } from './catalog';
import { colors, locale, readBloodPressure, Text, type BpReading } from './host';
import { fmtNum, HCard, HTitle } from './kit';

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
    </>
  );
}
