/**
 * Grade de widgets da tela Hoje (antes era a tela "Painel", juntada em 2026-12-07): desenhar um item salvo
 * (`DashItem` = métrica + variação) e o seletor de "Adicionar widget" / trocar o formato.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import { CARD_PREFIX, cardOf, DEFAULT_DASH, hasDataFor, isOn, METRIC, METRICS, settingOf, type CardDef, type Ctx, type MetricDef, type WItem } from './catalog';
import Svg, { Path, Text as SvgText } from 'react-native-svg';
import { dashboardOf as buildDashboard } from './core/dashboard';
import { dayKey, fmtSleep, type DashItem, type DayHealth, type HomeLayout } from './health';
import { datesToCheck, seenOnSomeDay } from './core/presence';
import { clockTotals } from './core/day24';
import { colors, Header, radius, Screen, Text, tr } from './host';
import { ActivityRings, fmtNum } from './kit';
import { LegendList, Widget } from './widgets';

export const newWidgetId = () => Math.random().toString(36).slice(2, 9);
const nVariants = (m: MetricDef) => m.variants ?? 5;
/** Variações que ocupam a largura toda. */
export const isFullWidget = (it: { m: string; v: number }) => {
  if (cardOf(it.m)) return true;
  const m = METRIC(it.m);
  return !!m && (m.wide ?? (m.special ? [1, 2] : [4, 5])).includes(it.v);
};

/** Grade padrão: todas as métricas, na ordem do Rod (com ou sem dado; a pessoa arruma depois). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
/** Indicadores calculados por nós: nenhuma marca exporta para o Apple Saúde ou o Health Connect. */
const ESTIMATED = new Set<string>(); // Sem selo "Estimativa" na home (Rod, 2026-12-09); a explicação fica na tela de detalhe

/**
 * O widget aparece na home quando o relógio/pulseira já entregou aquele dado ALGUMA vez (todo o histórico guardado,
 * inclusive estresse e pressão em dias fora da lista do Health); no dia sem leitura mostra "–" e "Sem dados" (Rod, 15/12).
 * Sem nenhum dado, fica só em Adicionar widget. Resultado guardado por lista (ela só muda quando chega dado novo).
 */
const seen = new WeakMap<object, Map<string, boolean>>();
export function hasMetricData(m: string, c: Ctx): boolean {
  const def = METRICS.find((x) => x.id === m);
  if (!def || def.special) return true;
  const key = m === 'bp' ? c.bp : m === 'stress' ? c.stress ?? c.days : c.days;
  let cache = seen.get(key as object);
  if (!cache) { cache = new Map(); seen.set(key as object, cache); }
  const hit = cache.get(m);
  if (hit != null) return hit;
  const extra = m === 'bp' ? (c.bp ?? []).map((r) => dayKey(new Date(r.at))) : m === 'stress' ? (c.stress ?? []).map((d) => d.date) : [];
  const dates = datesToCheck(c.days.map((d) => d.date), extra, c.sel);
  const ok = seenOnSomeDay(dates, (sel) => { try { return !def.build({ ...c, sel }).noData; } catch { return false; } });
  cache.set(m, ok);
  return ok;
}

/** Tem leitura de verdade no dia escolhido (`c.sel`)? Cartões e especiais (metas, 24 horas) decidem sozinhos. */
export function hasDayData(m: string, c: Ctx): boolean {
  if (m.startsWith(CARD_PREFIX)) return true;
  const def = METRICS.find((x) => x.id === m);
  if (!def || def.special) return true;
  try { return !def.build(c).noData; } catch { return false; }
}

export const defaultWidgets = (_days: DayHealth[]): DashItem[] => DEFAULT_DASH.map((x) => ({ id: `d-${x.m}`, m: x.m, v: x.v }));

export { DEFAULT_CARDS, UNIFIED } from './core/dashboard';
/** Painel da tela Hoje = UMA lista (cartões e widgets juntos). A lógica fica em core/dashboard (testada). */
export const dashboardOf = (h: { dash?: DashItem[]; days: DayHealth[]; layout: HomeLayout }): DashItem[] => buildDashboard(h, (m) => !!METRIC(m), DEFAULT_DASH);

/** Metas em anéis (3 variações). */
function GoalsWidget({ c, v, it, onPress, onLongPress, style }: { c: Ctx; v: number; it: WItem; onPress?: () => void; onLongPress?: () => void; style?: ViewStyle }) {
  const d = c.days.find((x) => x.date === c.sel);
  const items = [
    { label: tr('Steps'), color: '#22C55E', val: d?.steps, goal: c.goals.steps, txt: `${fmtNum(d?.steps)} / ${fmtNum(c.goals.steps)}` },
    { label: tr('Distance'), color: '#F0A23A', val: d?.distanceM, goal: c.goals.distanceM, txt: `${fmtNum(c.toDist(d?.distanceM ?? 0), 1)} / ${fmtNum(c.toDist(c.goals.distanceM), c.toDist(c.goals.distanceM) % 1 ? 1 : 0)} ${c.units.distance}` },
    { label: tr('Active time'), color: '#9B51E0', val: d?.exerciseMin, goal: c.goals.exerciseMin, txt: `${fmtNum(d?.exerciseMin)} / ${fmtNum(c.goals.exerciseMin)} min` },
    { label: tr('Sleep'), color: '#1E9BF0', val: d?.sleepMin, goal: c.goals.sleepMin, txt: `${Math.floor((d?.sleepMin ?? 0) / 60)}h ${Math.round((d?.sleepMin ?? 0) % 60)}m / ${Math.round(c.goals.sleepMin / 60)}h` },
  ];
  const rings = <ActivityRings size={v === 1 ? 230 : v === 2 ? 100 : 130} rings={items.map((x) => ({ value: (x.val ?? 0) / Math.max(1, x.goal), color: x.color }))} />;
  const dot = (color: string) => <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: color }} />;
  const legend = (txt: boolean) => items.map((x) => (
    <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {dot(x.color)}
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: colors.muted }}>{x.label}</Text>
      {txt && <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{x.txt}</Text>}
    </View>
  ));
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={380} style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="checkmark-done" size={16} color={colors.muted} />
        <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted }}>{it.s?.title?.trim() || tr('Goals')}</Text>
      </View>
      {v === 1 && <View style={{ alignItems: 'center', gap: 12 }}>{rings}<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>{items.map((x) => <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>{dot(x.color)}<Text style={{ fontSize: 12, color: colors.muted }}>{x.label}</Text></View>)}</View></View>}
      {v === 2 && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>{rings}<View style={{ flex: 1, gap: 6 }}>{legend(true)}</View></View>}
      {v === 3 && <View style={{ alignItems: 'center', gap: 10 }}>{rings}<View style={{ alignSelf: 'stretch', gap: 4 }}>{legend(false)}</View></View>}
      {isOn(it, 'legend') && v === 1 && <LegendList items={items.map((x) => ({ c: x.color, l: x.label }))} />}
    </Pressable>
  );
}

const DAY_COL = () => ({ activity: '#4ADE80', worn: colors.faint, light: '#1E9BF0', deep: '#0B57A6', rem: '#E040C8', awake: '#FF9F5A', off: colors.border });
const dayLegend = () => {
  const k = DAY_COL();
  return [{ c: k.activity, l: tr('Activity') }, { c: k.worn, l: tr('Worn') }, { c: k.light, l: tr('Light sleep') }, { c: k.deep, l: tr('Deep sleep') }, { c: k.rem, l: tr('REM sleep') }, { c: k.awake, l: tr('Awake') }, { c: k.off, l: tr('Not worn') }];
};
type Span = { h0: number; h1: number; color: string; o?: number };

/**
 * 24 horas em relógio (variação 4, referência do Rod): dois anéis de 12 h (dentro = 0 a 12 h, fora = 12 a 24 h) ou um de 24 h.
 * Cinza = relógio no pulso (cada medida de frequência cardíaca conta por `hrMinutes`), verde = horas com passos, cores = sono.
 */
/** `size` = relógio reduzido (widget de meia largura): mesma geometria, números das horas maiores na escala para continuarem legíveis. */
function DualClock({ c, it, size }: { c: Ctx; it: WItem; size?: number }) {
  const k = DAY_COL();
  const mode24 = isOn(it, 'mode24');
  const bottom = mode24 && isOn(it, 'midnightBottom');
  const hrMin = parseInt(settingOf(it, 'hrMinutes') ?? '10', 10) || 10;
  const dayStart = new Date(`${c.sel}T00:00:00`).getTime();
  const H = (ms: number, base = dayStart) => (ms - base) / 3600e3;
  const [now] = useState(() => Date.now());
  const nowH = c.isToday ? H(now) : 24;
  const spans: Span[] = [];
  const stageSpans = (base: number, from: number, to: number, o?: number) => {
    const key = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    // noites que terminam no dia e no dia seguinte (a de hoje à noite pode começar antes da meia-noite)
    for (const date of [key(base), key(base + 864e5)]) {
      for (const sg of c.days.find((d) => d.date === date)?.stages ?? []) {
        const h0 = Math.max(from, H(sg.a, base)), h1 = Math.min(to, H(sg.b, base));
        if (h1 > h0) spans.push({ h0, h1, color: k[sg.s], o });
      }
    }
  };
  if (c.isToday && c.today && c.today.date === c.sel) {
    for (const p of c.today.hr) { const h = H(p.t); if (h >= 0 && h < 24) spans.push({ h0: h, h1: Math.min(24, h + hrMin / 60), color: k.worn }); }
    c.today.stepsByHour.forEach((n, h) => { if (n > 250) spans.push({ h0: h, h1: h + 1, color: k.activity }); });
  }
  stageSpans(dayStart, 0, Math.min(24, nowH));
  if (c.isToday && isOn(it, 'yesterday')) stageSpans(dayStart - 864e5, nowH, 24, isOn(it, 'yesterdayDim') ? 0.35 : 1);

  const S = 250, C = S / 2, R1 = 96, R2 = 64, SW = 15;
  const ang = (h: number, ring: 'in' | 'out' | 'one') => (ring === 'one' ? (h / 24) * 360 + (bottom ? 180 : 0) : ((ring === 'out' ? h - 12 : h) / 12) * 360);
  const P = (r: number, a: number) => ({ x: C + r * Math.sin((a * Math.PI) / 180), y: C - r * Math.cos((a * Math.PI) / 180) });
  const arc = (r: number, a0: number, a1: number): string => {
    if (a1 - a0 >= 359.9) return `${arc(r, a0, a0 + 180)} ${arc(r, a0 + 180, a0 + 359.9)}`;
    const p = P(r, a0), q = P(r, a1);
    return `M ${p.x} ${p.y} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${q.x} ${q.y}`;
  };
  const paths: { d: string; color: string; o?: number; w: number }[] = [];
  const put = (sp: Span) => {
    if (mode24) { paths.push({ d: arc(R1, ang(sp.h0, 'one'), ang(sp.h1, 'one')), color: sp.color, o: sp.o, w: SW + 4 }); return; }
    if (sp.h0 < 12) paths.push({ d: arc(R2, ang(sp.h0, 'in'), ang(Math.min(12, sp.h1), 'in')), color: sp.color, o: sp.o, w: SW });
    if (sp.h1 > 12) paths.push({ d: arc(R1, ang(Math.max(12, sp.h0), 'out'), ang(sp.h1, 'out')), color: sp.color, o: sp.o, w: SW });
  };
  const track = mode24 ? [{ d: arc(R1, 0, 360), w: SW + 4 }] : [{ d: arc(R1, 0, 360), w: SW }, { d: arc(R2, 0, 360), w: SW }];
  // cinza primeiro, depois passos e sono por cima
  [...spans].sort((a, b) => (a.color === k.worn ? -1 : b.color === k.worn ? 1 : 0)).forEach(put);
  // Reduzido: folga em volta (viewBox maior) e fonte que dá pelo menos 10,5 px na tela
  const pad = size ? 18 : 0, VB = S + 2 * pad;
  const fs = size ? Math.max(14, (10.5 * VB) / size) : 14;
  const rOut = size ? R1 + (mode24 ? SW + 4 : SW) / 2 + fs * 0.62 + 2 : R1 + 22;
  const rIn = size ? R2 - SW / 2 - fs * 0.62 - 2 : R2 - 24;
  const labels = mode24
    ? [0, 6, 12, 18].map((h) => ({ h, ...P(rOut, ang(h, 'one')) }))
    : [...[12, 15, 18, 21].map((h) => ({ h, ...P(rOut, ang(h, 'out')) })), ...[0, 3, 6, 9].map((h) => ({ h, ...P(rIn, ang(h, 'in')) }))];
  const nowRing = mode24 ? 'one' : nowH >= 12 ? 'out' : 'in';
  const nowR = nowRing === 'in' ? R2 : R1;
  const na = ang(nowH, nowRing);
  return (
    <View style={{ alignItems: 'center' }}>
      <Svg width={size ?? S} height={size ?? S} viewBox={`${-pad} ${-pad} ${VB} ${VB}`}>
        {track.map((t, i) => <Path key={`t${i}`} d={t.d} stroke={k.off} strokeOpacity={0.6} strokeWidth={t.w} fill="none" />)}
        {paths.map((p, i) => <Path key={i} d={p.d} stroke={p.color} strokeOpacity={p.o ?? 1} strokeWidth={p.w} fill="none" />)}
        {c.isToday && isOn(it, 'nowMark') && <Path d={arc(nowR, na - 1.6, na + 1.6)} stroke={colors.primary} strokeWidth={(mode24 ? SW + 4 : SW) + 8} fill="none" />}
        {labels.map((l) => <SvgText key={l.h} x={l.x} y={l.y + fs * 0.36} fontSize={fs} fill={colors.muted} textAnchor="middle">{String(l.h)}</SvgText>)}
      </Svg>
    </View>
  );
}

/** 24 horas (4 variações). */
function DayWidget({ c, v, it, onPress, onLongPress, style }: { c: Ctx; v: number; it: WItem; onPress?: () => void; onLongPress?: () => void; style?: ViewStyle }) {
  // 1 = relógio grande (Rod, 2026-12-09); 2 = meia largura com o relógio reduzido e os totais (Rod, 14/12, opção A).
  // Painéis salvos com as variações antigas 3 e 4 caem no grande.
  const [info, setInfo] = useState(false); // ⓘ mostra o que cada cor quer dizer
  const [w, setW] = useState(0);
  if (v === 2) {
    const k = DAY_COL();
    const t = clockTotals(c.days, c.today, c.sel, Date.now());
    const line = (color: string, label: string, val: string) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
        <Text style={{ flex: 1, fontSize: 14, color: colors.text }}>{label} {val.replace(/ /g, '\u00A0')}</Text>{/* fonte grande: quebra entre o rótulo e o valor, nunca no meio de "6h 26m" */}
      </View>
    );
    return (
      <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={380} style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }, style]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="calendar-outline" size={16} color={colors.muted} />
          <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted }}>{it.s?.title?.trim() || tr('24 Hours')}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </View>
        <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))} style={{ alignItems: 'center' }}>
          {w > 0 && <DualClock c={c} it={it} size={Math.min(w, 200)} />}
        </View>
        <View style={{ gap: 4 }}>
          {line(k.light, tr('Sleep'), fmtSleep(t.sleepMin))}
          {t.activeMin != null && line(k.activity, tr('Active'), fmtSleep(t.activeMin))}
        </View>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={380} style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="calendar-outline" size={16} color={colors.muted} />
        <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted }}>{it.s?.title?.trim() || tr('24 Hours')}</Text>
        <Pressable onPress={() => setInfo((x) => !x)} hitSlop={10} testID="day24-info">
          <Ionicons name={info ? 'information-circle' : 'information-circle-outline'} size={18} color={info ? colors.primary : colors.muted} />
        </Pressable>
      </View>
      <DualClock c={c} it={it} />
      {(info || isOn(it, 'legend')) && <LegendList items={dayLegend()} />}
    </Pressable>
  );
}

/** Um widget salvo, desenhado para o dia do `ctx`. */
export function DashWidget({ c, item, onPress, onLongPress, testID, style }: { c: Ctx; item: WItem; onPress?: () => void; onLongPress?: () => void; testID?: string; style?: ViewStyle }) {
  const m = METRIC(item.m);
  if (!m) return null;
  if (m.special === 'goals') return <GoalsWidget c={c} v={item.v} it={item} onPress={onPress} onLongPress={onLongPress} style={style} />;
  if (m.special === 'day24') return <DayWidget c={c} v={item.v} it={item} onPress={onPress} onLongPress={onLongPress} style={style} />;
  const sp = { ...m.build(item.s ? { ...c, opt: item.s } : c), estimate: ESTIMATED.has(m.id) };
  const title = item.s?.title?.trim();
  return <Widget spec={title ? { ...sp, label: title, short: title } : sp} variant={item.v} legend={isOn(item, 'legend')} onPress={onPress} onLongPress={onLongPress} testID={testID} style={style} />;
}

/** `changing` = trocando o formato de um widget que já está na grade (abre direto nas variações da métrica). */
export type Pick = { metric?: string; changing?: string };

/** "Adicionar widget": lista de métricas, depois as variações da escolhida. Abre por cima da tela Hoje (a rolagem dela não se perde). */
export function WidgetPicker({ c, pick, cards = [], onClose, onChoose }: { c: Ctx; pick: Pick; /** cartões fixos que não estão no painel */ cards?: CardDef[]; onClose: () => void; onChoose: (metric: string, variant: number) => void }) {
  const [metric, setMetric] = useState(pick.metric);
  const m = metric ? METRIC(metric) : undefined;
  const back = () => (metric && !pick.changing ? setMetric(undefined) : onClose());
  const row = (x: MetricDef) => (
    <Pressable key={x.id} onPress={() => setMetric(x.id)} testID={`dash-add-${x.id}`} style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <Ionicons name={x.icon} size={24} color={colors.text} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{x.label}</Text>
        <Text style={{ fontSize: 13, color: colors.muted }}>{nVariants(x)} {tr('variants')}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.faint} />
    </Pressable>
  );
  const cardRow = (x: CardDef) => (
    <Pressable key={x.id} onPress={() => onChoose(`${CARD_PREFIX}${x.id}`, 1)} testID={`dash-add-card-${x.id}`} style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <Ionicons name={x.icon} size={24} color={x.color} />
      <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: colors.text }}>{x.label}</Text>
      <Ionicons name="add-circle" size={22} color={colors.primary} />
    </Pressable>
  );
  const heading = (t: string) => <Text style={{ width: '100%', fontSize: 14, fontWeight: '700', color: colors.primary, marginTop: 8 }}>{tr(t)}</Text>;
  return (
    <Modal visible animationType="slide" onRequestClose={back}>
      <Screen>
        <Header title={m ? m.label : 'Add widget'} onLeft={back} />
        <ScrollView testID="dash-pick" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {!m && (
            <>
              {cards.length > 0 && heading('Cards')}
              {cards.map(cardRow)}
              {heading('Widgets')}
              {/* Só o que já tem leitura de verdade (Rod, 14/12: sem informação, nada na Saúde) */}
              {METRICS.filter((x) => hasDataFor(x, c)).map(row)}
            </>
          )}
          {!!m && Array.from({ length: nVariants(m) }, (_, i) => i + 1).map((v) => (
            <View key={v} style={{ width: isFullWidget({ m: m.id, v }) ? '100%' : '48%' }}>
              <DashWidget c={c} item={{ id: `pick-${v}`, m: m.id, v }} onPress={() => onChoose(m.id, v)} testID={`dash-variant-${v}`} />
            </View>
          ))}
        </ScrollView>
      </Screen>
    </Modal>
  );
}
