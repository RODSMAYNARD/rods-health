/**
 * "Medir agora" na pulseira do app, igual nos dois apps (desenho aprovado pelo Rod em 2026-12-12, ProteinWay
 * docs/mockups/medir-agora.png): 1) botão + estado da pulseira, 2) medindo com anel e contagem + Cancelar,
 * 3) resultado na hora com selo "Medido pela pulseira", 4) erro em caixa laranja + Tentar de novo.
 * O app só entrega a ponte (host.measureBloodPressure / measureHeartRate / bandInfo); a tela é toda daqui.
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  bandInfo, bandRoute, Btn, canMeasureBp, canMeasureHr, colors, measureBloodPressure, measureHeartRate, PlainText, Text, TextLink, tr,
  type BpReading, type MeasureError,
} from './host';
import { Ring } from './kit';

export type Measured = { kind: 'bp'; reading: BpReading } | { kind: 'hr'; bpm: number; at: number };

const ERR: Record<MeasureError, string> = {
  'no-band': 'No band paired yet. Pair it in Fitness band.',
  bluetooth: 'Turn on Bluetooth and allow nearby devices, then try again.',
  busy: 'The band is busy with another reading. Try again in a minute.',
  'no-reading': 'Tighten the band on your wrist, turn on Bluetooth and keep the phone close.',
  failed: 'Tighten the band on your wrist, turn on Bluetooth and keep the phone close.',
};

export const canMeasure = (kind: 'bp' | 'hr') => (kind === 'bp' ? canMeasureBp() : canMeasureHr());

export function MeasureNow({ kind, onMeasured }: { kind: 'bp' | 'hr'; onMeasured: (m: Measured) => void }) {
  const est = kind === 'bp' ? 25 : 15; // segundos que a pulseira costuma levar
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [err, setErr] = useState<MeasureError>('failed');
  const [secs, setSecs] = useState(0);
  const [band, setBand] = useState<{ name: string; connected: boolean; battery?: number } | null>(null);
  const run = useRef(0);

  useEffect(() => { let alive = true; void bandInfo().then((b) => { if (alive) setBand(b); }); return () => { alive = false; }; }, [phase]);
  useEffect(() => {
    if (phase !== 'busy') return;
    const t0 = Date.now();
    const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 250);
    return () => clearInterval(id);
  }, [phase]);

  if (!canMeasure(kind)) return null;

  const start = async () => {
    const me = ++run.current;
    setSecs(0); setPhase('busy');
    if (kind === 'bp') {
      const r = await measureBloodPressure();
      if (me !== run.current) return; // cancelado
      if (r.reading) { setPhase('done'); onMeasured({ kind: 'bp', reading: r.reading }); } else { setErr(r.error ?? 'failed'); setPhase('error'); }
    } else {
      const r = await measureHeartRate();
      if (me !== run.current) return;
      if (r.bpm) { setPhase('done'); onMeasured({ kind: 'hr', bpm: r.bpm, at: r.at ?? Date.now() }); } else { setErr(r.error ?? 'failed'); setPhase('error'); }
    }
  };
  const cancel = () => { run.current++; setPhase('idle'); };
  const bandName = band?.name ?? tr('your band');

  if (phase === 'busy') {
    const left = Math.max(0, est - secs);
    return (
      <View testID="measure-busy" style={{ alignItems: 'center', gap: 10, paddingVertical: 6 }}>
        <Ring value={Math.min(1, secs / est)} size={150} stroke={12} color={colors.success} track={colors.surface}>
          <View style={{ alignItems: 'center' }}>
            <PlainText style={{ fontSize: 32, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{secs < est ? `${left} s` : '…'}</PlainText>
            <PlainText style={{ fontSize: 12, color: colors.muted }}>{tr('of about')} {est}</PlainText>
          </View>
        </Ring>
        <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Measuring…</Text>
        <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted, textAlign: 'center' }}>{kind === 'bp' ? 'Keep still, with your arm resting at heart level.' : 'Keep still with the band snug on your wrist.'}</Text>
        <Btn title="Cancel" variant="secondary" onPress={cancel} testID="measure-cancel" style={{ alignSelf: 'stretch' }} />
      </View>
    );
  }

  return (
    <View style={{ gap: 8 }}>
      {phase === 'done' && (
        <View testID="measure-done" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.successSoft ?? colors.surface }}>
          <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.success }}>✓ {tr('Measured by')} {bandName}</PlainText>
        </View>
      )}
      {phase === 'error' && (
        <View testID="measure-error" style={{ gap: 2, padding: 12, borderRadius: 12, backgroundColor: colors.warnSoft ?? colors.surface }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.warn }}>Couldn't measure.</Text>
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.warn }}>{ERR[err]}</Text>
        </View>
      )}
      <Btn title={phase === 'done' ? 'Measure again' : phase === 'error' ? 'Try again' : 'Measure now'} onPress={start} testID="measure-now" />
      {phase === 'idle' && band && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: band.connected ? colors.success : colors.muted }} />
          <PlainText style={{ fontSize: 12, color: colors.muted }}>
            {band.name} {tr(band.connected ? 'connected' : 'paired')}{band.battery != null ? ` · ${band.battery}%` : ''}
          </PlainText>
        </View>
      )}
      {phase === 'error' && err === 'no-band' && bandRoute() && <TextLink title="Open Fitness band" onPress={() => router.push(bandRoute() as never)} />}
    </View>
  );
}
