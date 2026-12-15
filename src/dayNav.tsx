import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { StripDay } from './kit';
import { colors, DateScroller, locale, PlainText, Text } from './host';
import { dayKey, setSelDay, todayKey, type HealthView } from './health';

/**
 * Faixa de dias da Saúde (AS1): a MESMA da tela inicial da Saúde e da H2 (DateScroller), em todas as telas de detalhe
 * (Rod, 15/12: antes os detalhes tinham "‹ dia ›"). O anel enche com a % da meta de passos; dias sem dado ficam com o
 * trilho vazio; futuros apagados. Toque escolhe o dia, que vale para a Saúde toda (setSelDay).
 * Usar dentro de um ScrollView com padding 16 dos lados (largura = tela menos 32).
 */
export function DayStrip({ h, testID = 'health' }: { h: HealthView; testID?: string }) {
  const sel = h.selDate;
  const { width: winW } = useWindowDimensions();
  const byDate = useMemo(() => new Map(h.days.map((d) => [d.date, d])), [h.days]);
  return (
    <View testID={`${testID}-days`} style={{ gap: 6 }}>
      <DayLine date={sel} testID={`${testID}-day-header`} />
      <DateScroller width={winW - 32} focus={new Date(`${sel}T12:00:00`)} renderDay={({ d, off, cw }: { d: Date; off: number; cw: number }) => {
        const k = dayKey(d), x = byDate.get(k), future = off > 0;
        const f = x?.steps != null && x.steps > 0 ? x.steps / Math.max(1, h.goals.steps) : null;
        return <StripDay key={k} date={d} cw={cw} frac={f} selected={k === sel} today={off === 0} past={off < 0} onPress={future ? undefined : () => setSelDay(k)} testID={`${testID}-day-${k}`} />;
      }} />
    </View>
  );
}

/** Dia + mês curto, sem ponto: "30 nov" / "30 Nov" (Rod, 15/12: "Vendo segunda, 30 de …" não cabia). */
export function shortDate(date: string, loc: string): string {
  const d = new Date(`${date}T12:00:00`);
  return `${d.getDate()} ${d.toLocaleDateString(loc, { month: 'short' }).replace('.', '')}`;
}

/** Linha acima da faixa: só a data; com outro dia escolhido, "← Voltar para hoje". */
function DayLine({ date, testID }: { date: string; testID: string }) {
  const isToday = date === todayKey();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 36 }} testID={testID}>
      <PlainText numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, fontWeight: '600', color: isToday ? colors.muted : colors.primary }}>{shortDate(date, locale())}</PlainText>
      {!isToday && (
        <Pressable onPress={() => setSelDay(todayKey())} hitSlop={6} accessibilityRole="button" testID={`${testID}-today`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.primarySoft }}>
          <Ionicons name="arrow-back" size={15} color={colors.primary} />
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primary }}>Back to today</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Seletor de dia das telas de detalhe: a faixa da tela inicial da Saúde. */
export function DayNav({ h }: { h: HealthView }) {
  return <DayStrip h={h} testID="detail" />;
}
