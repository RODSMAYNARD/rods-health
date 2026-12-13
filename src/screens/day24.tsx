/**
 * Card "24 horas" aberto (desenho aprovado pelo Rod em 13/12/2026, docs/mockups/medida-completa-24h.png do ProteinWay):
 * o mesmo gráfico do Sono (faixas dos estágios + botões da FC e da SpO2) numa janela de 24 h, com o botão Atividade.
 * Hoje = as últimas 24 horas até agora; outro dia = da meia-noite à meia-noite dele.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { DayNav } from '../dayNav';
import { fmtSleep, todayKey, useHealth } from '../health';
import { colors, Header, locale, PlainText, routes, Screen, Text, tr } from '../host';
import { HCard, HealthNotice, HTitle, Hypnogram, LegendRow, MC, STAGE_COLOR } from '../kit';
import { MockBand } from '../mock';
import { useWindowSignals } from '../nightData';
import type { SleepSeg } from '../core/types';
import { dayOverview } from '../core/day24';

export default function Day24Detail() {
  const h = useHealth();
  const isToday = h.selDate === todayKey();
  // "agora" fixo enquanto a tela está aberta: a janela não anda a cada render
  const [now] = useState(() => Date.now());
  const a = isToday ? now - 864e5 : new Date(`${h.selDate}T00:00:00`).getTime();
  const b = isToday ? now : a + 864e5;
  const sig = useWindowSignals(a, b, h.isSample, (d) => h.days.find((x) => x.date === d)?.steps);
  // fases do sono de todas as noites que tocam a janela, cortadas nela
  const segs: SleepSeg[] = h.days.flatMap((d) => d.stages ?? [])
    .filter((s) => s.b > a && s.a < b)
    .map((s) => ({ ...s, a: Math.max(a, s.a), b: Math.min(b, s.b) }))
    .sort((x, y) => x.a - y.a);
  const ov = dayOverview(segs, sig?.steps ?? [], a, b);
  const fmt = (t: number) => new Date(t).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const pct = (min: number) => `${Math.round((min / ov.totalMin) * 100)}%`;
  return (
    <Screen>
      <Header title={tr('24 Hours')} />
      <ScrollView testID="health-day24" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {h.isSample && <HealthNotice isSample onPress={() => router.push(routes.integrations)} />}
        <DayNav h={h} />
        <HTitle title={tr('Your day in 24 hours')} />
        <HCard>
          <PlainText style={{ fontSize: 13, color: colors.muted }}>{fmt(a)} – {fmt(b)}</PlainText>
          {sig ? (
            <Hypnogram key={`${a}`} segs={segs} range={[a, b]} hr={sig.hr} spo2Pts={sig.spo2} activity={sig.steps} startWith={sig.hr.length > 1 ? 'hr' : undefined} showSpan={false} />
          ) : (
            <View style={{ height: 200 }} />
          )}
          <View style={{ gap: 8 }}>
            <LegendRow color={STAGE_COLOR.light} label={tr('Sleep')} value={`${pct(ov.sleepMin)} · ${fmtSleep(ov.sleepMin)}`} frac={ov.sleepMin / ov.totalMin} />
            <LegendRow color={MC.move} label={tr('Active')} value={`${pct(ov.activeMin)} · ${fmtSleep(ov.activeMin)}`} frac={ov.activeMin / ov.totalMin} />
            <LegendRow color={colors.faint} label={tr('Still')} value={`${pct(ov.stillMin)} · ${fmtSleep(ov.stillMin)}`} frac={ov.stillMin / ov.totalMin} />
          </View>
          <Text style={{ fontSize: 12, color: colors.muted }}>Pinch to zoom, drag with one finger. Tap to see what was happening at that time.</Text>
        </HCard>
      </ScrollView>
    </Screen>
  );
}
