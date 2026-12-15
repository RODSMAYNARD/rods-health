import { Ionicons } from '@expo/vector-icons';
import { upToNow } from '../core/gaps';
import { router } from 'expo-router';
import { DayNav } from '../dayNav';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { BigNum, MinAvgMax, ZONE_COLORS, LEVEL_COLORS, Delta, DayChart, fmtNum, HCard, HealthNotice, HTitle, LegendRow, MC, PeriodChart, RANGE_OPTIONS, RangeTabs, type RangeId, type TrendPoint } from '../kit';
import { Text } from '../host';
import { Btn, Header, Screen } from '../host';
import { useDayHr } from '../nightData';
import { dayKey, fmtClock, hrZones, HR_ZONES, maxHrFor, sampleAllowed, setSample, todayKey, typicalRange, typicalStatus, useHealth, type DayHealth, type TypicalKey } from '../health';
import { DEFAULT_MAX_HR, sharePct, TYPICAL } from '../core/indicators';
import { locale, tr } from '../host';
import { routes, useHealthProfile } from '../host';
import { colors, radius } from '../host';
import { MockBand } from '../mock';
import { StressCard } from '../stressCard';

/**
 * Coração (como Apple Saúde / Whoop / Garmin / Eight Sleep): batimentos de hoje, zonas (tempo e % do tempo nas zonas),
 * FC de repouso e VFC (hoje ao lado da média de 30 dias, com a faixa típica sombreada no gráfico), FC média e VO2 máx.
 */

/** Faixas aproximadas de VO2 máx. (ml/kg/min); variam com idade e sexo, por isso só "guia". */
const VO2_BANDS = [
  { label: 'Low', color: LEVEL_COLORS[0] },
  { label: 'Below average', color: LEVEL_COLORS[1] },
  { label: 'Average', color: LEVEL_COLORS[2] },
  { label: 'Good', color: LEVEL_COLORS[3] },
  { label: 'Excellent', color: LEVEL_COLORS[4] },
] as const;
/** Nomes das zonas nesta tela ('Light' sozinho já é "Claro" no dicionário, por isso 'Easy'). */
const ZONE_NAMES: Record<number, string> = { 1: 'Very light', 2: 'Easy', 3: 'Moderate', 4: 'Hard', 5: 'Maximum' };
type Range = RangeId;
type Zone = (typeof HR_ZONES)[number];

const parseKey = (k: string) => new Date(`${k}T12:00:00`);
const shortDate = (k: string) => parseKey(k).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
const fmt1 = (v: number) => fmtNum(v, 1);
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`);
const isNum = (v: unknown): v is number => typeof v === 'number' && isFinite(v);

/** "Hoje", "Ontem" ou a data curta. */
function dayLabel(k: string) {
  if (k === todayKey()) return tr('Today');
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (k === dayKey(y)) return tr('Yesterday');
  return shortDate(k);
}

/** Último dia com valor para a métrica (mais recente primeiro). */
function latest(days: DayHealth[], f: (d: DayHealth) => number | undefined, end?: string) {
  for (let i = days.length - 1; i >= 0; i--) {
    if (end && days[i].date > end) continue;
    const v = f(days[i]);
    if (isNum(v)) return { date: days[i].date, value: v };
  }
  return null;
}

/** Faixa típica da leitura (regra única: média dos 14 dias anteriores ± tolerância, mín. 3 dias), em números inteiros. */
function typicalBand(days: DayHealth[], date: string, key: TypicalKey): [number, number] | undefined {
  const t = typicalRange(days, date, key);
  return t ? [Math.round(t.lo), Math.round(t.hi)] : undefined;
}

/** "30 min · 18%" (parte do tempo nas zonas hoje); sem tempo nas zonas, só os minutos. */
const zoneValue = (min: number, pct: number | null) => (pct == null ? fmtMin(min) : `${fmtMin(min)} · ${min > 0 && pct === 0 ? '<1' : pct}%`);

/** Faixa de batimentos da zona, igual ao corte de `hrZones` (>= início, < fim). */
function zoneRange(z: Zone, maxHr: number) {
  const lo = Math.ceil(z.from * maxHr);
  if (z.to >= 2) return `${fmtNum(lo)}+ bpm`;
  return `${fmtNum(lo)}–${fmtNum(Math.ceil(z.to * maxHr) - 1)} bpm`;
}

function vo2Band(v: number) {
  return v < 35 ? 0 : v < 42 ? 1 : v < 50 ? 2 : v <= 55 ? 3 : 4;
}

/** Hoje (ou a leitura mais recente) ao lado da sua média dos 14 dias anteriores (a mesma base da faixa típica). */
function TodayVsAvg({ date, value, avg, unit, higherIsBetter, testID }: {
  date: string; value: number; avg?: number; unit: string; higherIsBetter: boolean; testID?: string;
}) {
  const diff = avg != null ? Math.round(value) - Math.round(avg) : null;
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{dayLabel(date)}</Text>
        <BigNum size="summary" value={fmtNum(value)} unit={unit} />
        {diff != null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Delta diff={diff} unit={` ${unit}`} higherIsBetter={higherIsBetter} />
            {diff !== 0 && <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: colors.muted }}>vs avg</Text>}
          </View>
        )}
      </View>
      <View style={{ width: 1, backgroundColor: colors.border }} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>14-day average</Text>
        <BigNum size="summary" value={fmtNum(avg)} unit={avg != null ? unit : undefined} />
      </View>
    </View>
  );
}

/** Valor principal do cartão (data e número grande). */
function MetricHead({ date, value, unit }: { date: string; value: string; unit: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{date}</Text>
      <BigNum size="summary" value={value} unit={unit} />
    </View>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontSize: 12, lineHeight: 17, color: colors.muted }}>{children}</Text>;
}

export default function Heart() {
  const h = useHealth();
  // antes de qualquer return: gancho (curva de FC do dia visto, também em dias passados)
  const pastHr = useDayHr(h.selDate, h.isSample);
  const { profile } = useHealthProfile();
  const [range, setRange] = useState<Range>('7');
  const openConnect = () => router.push(routes.integrations);

  if (!h.hasData) {
    return (
      <Screen>
        <Header title="Heart" />
        <ScrollView testID="health-heart" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
          <HealthNotice isSample={false} onPress={openConnect} />
          <HCard style={{ alignItems: 'center', paddingVertical: 28, gap: 12 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: MC.heart + '22', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="heart" size={32} color={MC.heart} />
            </View>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, textAlign: 'center' }}>No heart data yet</Text>
            <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 20 }}>See your heart rate through the day, resting heart rate, HRV, heart rate zones and cardio fitness from your device.</Text>
            <Btn title="Connect device" icon="watch-outline" onPress={openConnect} style={{ alignSelf: 'stretch' }} testID="health-heart-connect" />
            {sampleAllowed() && <Btn title="Try with sample data" variant="outline" icon="flask-outline" onPress={() => setSample(true)} style={{ alignSelf: 'stretch' }} testID="health-heart-sample" />}
          </HCard>
        </ScrollView>
      </Screen>
    );
  }

  // Hoje: batimentos do dia (só se a leitura do dia for de hoje mesmo)
  const todayK = todayKey();
  const ref = h.selDate; // o dia escolhido na tela Hoje
  const isToday = ref === todayK;
  const dayRec = h.days.find((d) => d.date === ref);
  // Dia passado: batimentos lidos do Health Connect/Saúde daquele dia (Rod, 2026-12-12: a curva sumia fora de hoje)
  // Só o que já aconteceu (core/gaps): leitura com hora no futuro não entra no gráfico nem em "Mais recente"
  const pts = upToNow(isToday && h.today?.date === todayK ? h.today.hr : !isToday && pastHr ? pastHr.map((p) => ({ t: p.t, bpm: p.v })) : []);
  const bpms = pts.map((p) => p.bpm);
  const minHr = dayRec?.minHr ?? (bpms.length ? Math.min(...bpms) : undefined);
  const maxHrToday = dayRec?.maxHr ?? (bpms.length ? Math.max(...bpms) : undefined);
  const avgHrToday = dayRec?.avgHr ?? (bpms.length ? Math.round(bpms.reduce((s, x) => s + x, 0) / bpms.length) : undefined);
  const last = pts.length ? pts[pts.length - 1] : null;

  // Zonas: FC máxima = 208 − 0,7 × idade (sem ano de nascimento, 190); minutos pelo intervalo real entre as leituras; % somam 100
  const age = profile.birthYear ? new Date().getFullYear() - profile.birthYear : null;
  const hasAge = age != null && age >= 10 && age <= 100;
  const maxHr = maxHrFor(age);
  const zones = hrZones(pts, maxHr);
  const zoneTotal = zones.reduce((s, z) => s + z.min, 0);
  const zonePct = sharePct(zones.map((z) => z.min));

  // Tendências: um ponto por dia do período (dia sem dado fica vazio, sem zero falso)
  const n = Number(range);
  const keys = Array.from({ length: n }, (_, i) => { const d = new Date(`${ref}T12:00:00`); d.setDate(d.getDate() - (n - 1 - i)); return dayKey(d); });
  const byDate = new Map(h.days.map((d) => [d.date, d] as const));
  const series = (f: (d: DayHealth) => number | undefined): TrendPoint[] => keys.map((k) => ({ label: shortDate(k), value: f(byDate.get(k) ?? { date: k }) }));

  // FC de repouso e VFC: leitura mais recente vs média de 30 dias + faixa típica sombreada (como no Eight Sleep)
  const rhr = latest(h.days, (d) => d.restingHr, ref);
  const rhrTyp = rhr ? typicalStatus(h.days, rhr.date, 'restingHr') : undefined;
  const rhrBand = rhr ? typicalBand(h.days, rhr.date, 'restingHr') : undefined;
  const hrv = latest(h.days, (d) => d.hrv, ref);
  const hrvTyp = hrv ? typicalStatus(h.days, hrv.date, 'hrv') : undefined;
  const hrvBand = hrv ? typicalBand(h.days, hrv.date, 'hrv') : undefined;
  const avgAny = h.days.some((d) => isNum(d.avgHr));
  const vo2 = latest(h.days, (d) => d.vo2max, ref);
  const vo2Series = series((d) => d.vo2max);
  const vo2Count = vo2Series.filter((p) => isNum(p.value)).length;
  const band = vo2 ? vo2Band(vo2.value) : 0;
  const hasTrends = !!(rhr || hrv || avgAny || vo2);

  return (
    <Screen>
      <Header title="Heart" />
      <ScrollView testID="health-heart" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        {h.isSample && <MockBand />}
        {h.isSample && <HealthNotice isSample onPress={openConnect} />}
        <DayNav h={h} />

        {(pts.length > 0 || (!isToday && dayRec?.avgHr != null)) && (
          <>
            <HTitle title={isToday ? 'Today' : dayLabel(ref)} />
            <HCard>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  <Ionicons name="heart" size={16} color={MC.heart} />
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: MC.heart }}>Heart rate</Text>
                </View>
                {last && (
                  <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>
                    {tr(isToday ? 'Latest' : 'Last reading')} {fmtNum(last.bpm)} bpm · {fmtClock(last.t)}
                  </Text>
                )}
              </View>
              {pts.length > 0 ? <DayChart points={pts.map((p) => ({ t: p.t, v: p.bpm }))} color={MC.heart} unit="bpm" statsOverride={{ min: isNum(dayRec?.minHr) ? dayRec!.minHr : undefined, avg: isNum(dayRec?.avgHr) ? dayRec!.avgHr : undefined, max: isNum(dayRec?.maxHr) ? dayRec!.maxHr : undefined }} />
              : <MinAvgMax min={isNum(minHr) ? fmtNum(minHr) : undefined} avg={isNum(avgHrToday) ? fmtNum(avgHrToday) : undefined} max={isNum(maxHrToday) ? fmtNum(maxHrToday) : undefined} unit="bpm" />}
            </HCard>

            {pts.length > 0 && (
            <>
            <HTitle title="Heart rate zones" />
            <HCard>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: colors.muted }}>{isToday ? 'Time in each zone today' : 'Time in each zone this day'}</Text>
                <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>
                  {fmtMin(zoneTotal)} {tr('total')}
                </Text>
              </View>
              {zones.map((z, i) => (
                <LegendRow
                  key={z.id}
                  color={ZONE_COLORS[i]}
                  label={`${tr(ZONE_NAMES[z.id] ?? z.name)} · ${zoneRange(z, maxHr)}`}
                  value={zoneValue(z.min, zonePct[i])}
                  frac={zoneTotal > 0 ? z.min / zoneTotal : 0}
                />
              ))}
              <Muted>
                {tr('Estimated max heart rate')}: {fmtNum(maxHr)} bpm ({hasAge ? tr('208 − 0.7 × your age') : tr('no age in your profile, so we use {n}').replace('{n}', fmtNum(DEFAULT_MAX_HR))}). {tr('Time counts the real gap between readings.')}
              </Muted>
              {!hasAge && (
                <Pressable onPress={() => router.push(routes.editProfile)} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID="health-heart-birthyear">
                  <Ionicons name="person-circle-outline" size={16} color={colors.primary} />
                  <Text style={{ flex: 1, fontSize: 13, color: colors.primary }}>Add your birth year in your profile for accurate zones</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                </Pressable>
              )}
            </HCard>
            </>
            )}
          </>
        )}

        {hasTrends && (
          <RangeTabs<Range> value={range} onChange={setRange} options={RANGE_OPTIONS} />
        )}

        <StressCard range={range} />

        {rhr && (
          <>
            <HTitle title="Resting HR" />
            <HCard>
              <TodayVsAvg date={rhr.date} value={rhr.value} avg={rhrTyp?.base} unit="bpm" higherIsBetter={false} testID="health-heart-rhr-vs-avg" />
              <PeriodChart key={range} data={series((d) => d.restingHr)} color={MC.heart} band={rhrBand} unit="bpm" />
              <Muted>Your heart rate while fully at rest. A lower trend usually comes with better fitness.</Muted>
              {rhrBand && <Muted>{tr('Typical range: your average of the previous 14 days')} ±{Math.round(TYPICAL.restingHr.tol * 100)}%.</Muted>}
            </HCard>
          </>
        )}

        {hrv && (
          <>
            <HTitle title="HRV" />
            <HCard>
              <TodayVsAvg date={hrv.date} value={hrv.value} avg={hrvTyp?.base} unit="ms" higherIsBetter testID="health-heart-hrv-vs-avg" />
              <PeriodChart key={range} data={series((d) => d.hrv)} color={MC.hrv} band={hrvBand} unit="ms" />
              <Muted>Higher than your usual often means you recovered well.</Muted>
              {hrvBand && <Muted>{tr('Typical range: your average of the previous 14 days')} ±{Math.round(TYPICAL.hrv.tol * 100)}%.</Muted>}
              <Muted>Night HRV: the average of the readings while you slept. iPhone measures SDNN and Android RMSSD, so compare only with yourself.</Muted>
            </HCard>
          </>
        )}

        {avgAny && (
          <>
            <HTitle title="Daily average HR" />
            <HCard>
              <PeriodChart key={range} data={series((d) => d.avgHr)} kind="bar" color={MC.heart} unit="bpm" />
            </HCard>
          </>
        )}

        {vo2 && (
          <>
            <HTitle title="Cardio fitness" right={<Text style={{ fontSize: 13, color: colors.muted }}>VO2 max</Text>} />
            <HCard>
              <MetricHead date={dayLabel(vo2.date)} value={fmt1(vo2.value)} unit="ml/kg/min" />
              <View style={{ gap: 6 }}>
                <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: VO2_BANDS[band].color }}>{VO2_BANDS[band].label}</Text>
                <View style={{ flexDirection: 'row', gap: 3 }}>
                  {VO2_BANDS.map((b, i) => (
                    <View key={b.label} style={{ flex: 1, height: 8, borderRadius: radius.sm, backgroundColor: b.color, opacity: i === band ? 1 : 0.25 }} />
                  ))}
                </View>
                <Muted>Rough guide, varies by age and sex.</Muted>
              </View>
              {vo2Count >= 2 && <PeriodChart key={range} data={vo2Series} color={MC.vo2} unit="ml/kg/min" dec={1} connect />}
            </HCard>
          </>
        )}

        {!pts.length && !hasTrends && (
          <HCard style={{ alignItems: 'center', paddingVertical: 24 }}>
            <Ionicons name="heart-outline" size={28} color={colors.muted} />
            <Text style={{ color: colors.muted, textAlign: 'center' }}>No heart data from your device yet.</Text>
          </HCard>
        )}

        <Text style={{ fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 4 }}>Not a medical device. Talk to a doctor about concerns.</Text>
      </ScrollView>
    </Screen>
  );
}
