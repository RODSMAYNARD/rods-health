/**
 * Widgets da Saúde (2026-12-05): cada métrica tem 5 variações, como no painel de relógio de referência, no NOSSO visual:
 *  1 medidor · 2 medidor + gráfico · 3 valor + faixa · 4 largo (valor + gráfico) · 5 grande (valor + estatísticas + gráfico).
 * `Widget` desenha qualquer `WSpec`; o catálogo (`WIDGETS`) monta o `WSpec` de cada métrica a partir dos dados do dia.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';
import { fmtNum, MC, type IconName } from './kit';
import { colors, radius, PlainText, Text, tr } from './host';

export type Zone = { to: number; color: string };
export type Series =
  | { kind: 'bars'; data: (number | undefined)[]; labels?: string[]; colors?: (string | undefined)[]; goal?: number; band?: [number, number]; max?: number; /** rótulos soltos (00 06 12 18 24), não um por barra */ spread?: boolean }
  | { kind: 'stack'; data: { a: number; b: number }[]; labels?: string[]; colorA: string; colorB: string; goal?: number }
  | { kind: 'line' | 'area'; data: number[]; /** posição de cada valor no eixo (0–1); sem ela, espaços iguais */ at?: number[]; cuts?: number[]; labels?: string[]; goal?: number; band?: [number, number]; bands?: { from: number; to: number; color: string }[] }
  | { kind: 'stages'; segs: { s: 'awake' | 'light' | 'deep' | 'rem'; a: number; b: number }[]; labels?: string[] }
  | { kind: 'range'; data: { hi?: number; lo?: number }[]; labels?: string[]; colorHi: string; colorLo: string };
export type WSpec = {
  label: string; short?: string; icon: IconName; color: string;
  value: string; unit?: string; value2?: string;
  status?: { text: string; color: string }; sub?: string;
  /** Indicador calculado pelo Reps (nenhuma marca exporta): mostra o selo "Estimate". */ estimate?: boolean;
  goalText?: string;
  frac?: number; zones?: Zone[]; marker?: boolean;
  bar?: { zones: Zone[]; at?: number };
  series?: Series;
  stats?: { v: string; l: string }[];
  legend?: { c: string; l: string; v: string }[];
  seg?: { v: number; color: string }[];
  noData?: boolean;
  /** Data da medida quando não é a do dia escolhido. */
  asOf?: string;
  /** Quanto de cada estado (variação "tempo em cada estado": o arco é dividido nessa proporção). */
  dist?: { v: number; color: string }[];
  /** Rótulo pequeno da legenda (ex.: "Últimos 7 dias"). */ legendNote?: string;
  /** Cor do arco de progresso (variação 6); padrão = `color`. */ arcColor?: string;
  /** Valor numa linha só nas variações sem medidor (ex.: "118/76" quando o medidor mostra 118 e 76 empilhados). */ valueLine?: string;
  /** Horário da medida (aparece ao lado do valor na variação larga). */ at?: string;
  /** Sinais vitais: faixa típica (média de 14 dias ± tolerância) e diferença para a média ("+3", "estável"). */
  vital?: { range: string; diff: string; ok: boolean };
};

const A0 = 160, SWEEP = 220;
const pt = (cx: number, cy: number, r: number, deg: number) => ({ x: cx + r * Math.cos((deg * Math.PI) / 180), y: cy + r * Math.sin((deg * Math.PI) / 180) });
const arc = (cx: number, cy: number, r: number, f0: number, f1: number) => {
  const a = pt(cx, cy, r, A0 + SWEEP * f0), b = pt(cx, cy, r, A0 + SWEEP * f1);
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${SWEEP * (f1 - f0) > 180 ? 1 : 0} 1 ${b.x} ${b.y}`;
};

/** Medidor em arco: com `zones` = faixas coloridas e marcador; sem = trilho cinza e arco de progresso. */
export function Arc({ frac, zones, color, marker, size = 1, noMarker }: { frac?: number; zones?: Zone[]; color: string; marker?: boolean; size?: number; noMarker?: boolean }) {
  const W = 120, H = 100, cx = 60, cy = 56, r = 46, sw = 9;
  const f = frac == null ? undefined : Math.max(0, Math.min(1, frac));
  let prev = 0;
  const dot = f != null ? pt(cx, cy, r, A0 + SWEEP * f) : null;
  return (
    <Svg width={W * size} height={H * size} viewBox={`0 0 ${W} ${H}`}>
      {zones?.length
        ? zones.map((z, i) => { const f0 = prev; prev = z.to; return <Path key={i} d={arc(cx, cy, r, f0 + 0.008, Math.max(f0 + 0.012, z.to - 0.008))} stroke={z.color} strokeWidth={sw} strokeLinecap="round" fill="none" />; })
        : <Path d={arc(cx, cy, r, 0, 1)} stroke={colors.border} strokeWidth={sw} strokeLinecap="round" fill="none" />}
      {!zones?.length && f != null && f > 0.004 && <Path d={arc(cx, cy, r, 0, Math.max(0.012, f))} stroke={color} strokeWidth={sw} strokeLinecap="round" fill="none" />}
      {!noMarker && (marker || zones?.length) && dot && <Circle cx={dot.x} cy={dot.y} r={7} fill={colors.surface} stroke={colors.text} strokeWidth={3} />}
    </Svg>
  );
}

const Dot = ({ c }: { c: string }) => <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c }} />;

/** Barra de progresso (meta) ou barra de faixas com marcador. */
function Track({ color, frac, bar, seg }: { color: string; frac?: number; bar?: WSpec['bar']; seg?: WSpec['seg'] }) {
  if (seg?.length) {
    const t = seg.reduce((s, x) => s + x.v, 0) || 1;
    return <View style={{ flexDirection: 'row', gap: 2, height: 8, borderRadius: 4, overflow: 'hidden' }}>{seg.map((x, i) => <View key={i} style={{ flex: x.v / t, backgroundColor: x.color }} />)}</View>;
  }
  if (bar) {
    let prev = 0;
    return (
      <View style={{ height: 14, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', gap: 2, height: 8, borderRadius: 4, overflow: 'hidden' }}>
          {bar.zones.map((z, i) => { const w = z.to - prev; prev = z.to; return <View key={i} style={{ flex: Math.max(0.001, w), backgroundColor: z.color }} />; })}
        </View>
        {bar.at != null && <View style={{ position: 'absolute', left: `${Math.max(2, Math.min(98, bar.at * 100))}%`, marginLeft: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: colors.surface, borderWidth: 3, borderColor: colors.text }} />}
      </View>
    );
  }
  const f = Math.max(0, Math.min(1, frac ?? 0));
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
      <View style={{ width: `${f * 100}%`, height: '100%', borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

const STAGE = () => ({ awake: MC.awake, rem: '#E040C8', light: '#1E9BF0', deep: '#0B57A6' } as const);
const STAGE_Y = { awake: 0, rem: 1, light: 2, deep: 3 } as const;

/** Gráfico do widget (barras, empilhadas, linha/área, hipnograma, faixas de máx/mín). */
export function WChart({ s, color, height, labels = true }: { s: Series; color: string; height: number; labels?: boolean }) {
  const [w, setW] = useState(0);
  const lab = s.labels;
  const perBar = (s.kind === 'bars' && !s.spread) || s.kind === 'stack';
  const body = (() => {
    if (w <= 0) return null;
    const H = height;
    if (s.kind === 'bars' || s.kind === 'stack') {
      const n = s.data.length, gap = n > 24 ? 1 : n > 12 ? 2 : 6, bw = (w - gap * (n - 1)) / n;
      const vals = s.kind === 'bars' ? s.data.map((v) => v ?? 0) : s.data.map((v) => v.a + v.b);
      const max = (s.kind === 'bars' && s.max) || Math.max(1e-9, s.goal ?? 0, ...vals) * 1.05;
      const y = (v: number) => H - Math.max(0, v / max) * (H - 2);
      return (
        <Svg width={w} height={H}>
          {s.kind === 'bars' && s.band && <Rect x={0} y={y(s.band[1])} width={w} height={Math.max(2, y(s.band[0]) - y(s.band[1]))} fill={color} opacity={0.14} />}
          {s.kind === 'bars' && s.data.map((v, i) => (
            v == null
              ? <Rect key={i} x={i * (bw + gap)} y={H - 3} width={bw} height={3} rx={2} fill={colors.border} />
              : <Rect key={i} x={i * (bw + gap)} y={y(v)} width={bw} height={Math.max(3, H - y(v))} rx={Math.min(3, bw / 2)} fill={s.colors?.[i] ?? (i === n - 1 ? color : color)} opacity={s.colors?.[i] ? 1 : i === n - 1 ? 1 : 0.38} />
          ))}
          {s.kind === 'stack' && s.data.map((v, i) => [
            <Rect key={`a${i}`} x={i * (bw + gap)} y={y(v.a)} width={bw} height={Math.max(2, H - y(v.a))} rx={2} fill={s.colorA} />,
            v.b > 0 ? <Rect key={`b${i}`} x={i * (bw + gap)} y={y(v.a + v.b)} width={bw} height={Math.max(2, y(v.a) - y(v.a + v.b) - 1)} rx={2} fill={s.colorB} /> : null,
          ])}
          {s.goal != null && <Line x1={0} x2={w} y1={y(s.goal)} y2={y(s.goal)} stroke={colors.faint} strokeWidth={1} strokeDasharray="4 4" />}
        </Svg>
      );
    }
    if (s.kind === 'line' || s.kind === 'area') {
      const d = s.data;
      if (d.length < 2) return null;
      const all = [...d, ...(s.band ?? []), ...(s.bands?.flatMap((b) => [b.from, b.to]) ?? [])];
      const lo = Math.min(...all), hi = Math.max(...all), span = Math.max(1e-9, hi - lo);
      const X = (i: number) => 4 + (s.at?.[i] ?? i / (d.length - 1)) * (w - 8);
      const Y = (v: number) => H - 5 - ((v - lo) / span) * (H - 10);
      // trechos separados onde ficou tempo sem leitura
      const runs = [0, ...(s.cuts ?? [])].map((from, k) => d.slice(from, s.cuts?.[k] ?? d.length).map((v, i) => `${X(from + i)},${Y(v)}`));
      const last = { x: X(d.length - 1), y: Y(d[d.length - 1]) };
      return (
        <Svg width={w} height={H}>
          {s.bands?.map((b, i) => <Rect key={i} x={0} y={Y(b.to)} width={w} height={Math.max(1, Y(b.from) - Y(b.to))} fill={b.color} opacity={0.22} />)}
          {s.band && <Rect x={0} y={Y(s.band[1])} width={w} height={Math.max(2, Y(s.band[0]) - Y(s.band[1]))} fill={color} opacity={0.14} />}
          {s.goal != null && <Line x1={0} x2={w} y1={Y(s.goal)} y2={Y(s.goal)} stroke={colors.faint} strokeWidth={1} strokeDasharray="4 4" />}
          {s.kind === 'area' && runs.map((r, k) => <Path key={k} d={`M ${r[0].split(',')[0]} ${H} L ${r.join(' L ')} L ${r[r.length - 1].split(',')[0]} ${H} Z`} fill={color} opacity={0.14} />)}
          {runs.map((r, k) => <Polyline key={k} points={(r.length > 1 ? r : [r[0], r[0]]).join(' ')} fill="none" stroke={s.bands ? colors.text : color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          <Circle cx={last.x} cy={last.y} r={3.5} fill={s.bands ? colors.text : color} />
        </Svg>
      );
    }
    if (s.kind === 'stages') {
      const a0 = Math.min(...s.segs.map((x) => x.a)), b1 = Math.max(...s.segs.map((x) => x.b)), span = Math.max(1, b1 - a0);
      const rh = H / 4, C = STAGE();
      return (
        <Svg width={w} height={H}>
          {s.segs.map((x, i) => <Rect key={i} x={((x.a - a0) / span) * w} y={STAGE_Y[x.s] * rh + 1} width={Math.max(2, ((x.b - x.a) / span) * w)} height={rh - 3} rx={3} fill={C[x.s]} />)}
        </Svg>
      );
    }
    const sr = s as Extract<Series, { kind: 'range' }>;
    const n = sr.data.length, gap = 6, bw = Math.max(4, (w - gap * (n - 1)) / n);
    const all = sr.data.flatMap((d) => [d.hi, d.lo]).filter((x): x is number => x != null);
    const lo = Math.min(...all), hi = Math.max(...all), span = Math.max(1e-9, hi - lo);
    const Y = (v: number) => H - 6 - ((v - lo) / span) * (H - 12);
    return (
      <Svg width={w} height={H}>
        {sr.data.map((d, i) => [
          d.hi != null ? <Rect key={`h${i}`} x={i * (bw + gap)} y={Y(d.hi) - 4} width={bw} height={8} rx={2} fill={sr.colorHi} /> : null,
          d.lo != null ? <Rect key={`l${i}`} x={i * (bw + gap)} y={Y(d.lo) - 4} width={bw} height={8} rx={2} fill={sr.colorLo} /> : null,
        ])}
      </Svg>
    );
  })();
  return (
    <View style={{ gap: 4 }}>
      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>{body}</View>
      {labels && !!lab?.length && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {lab.map((l, i) => <PlainText key={i} numberOfLines={1} style={{ fontSize: 11, color: colors.muted, textAlign: perBar ? 'center' : 'left', flex: perBar ? 1 : undefined }}>{l}</PlainText>)}
        </View>
      )}
    </View>
  );
}

const Big = ({ children, size = 34 }: { children: string; size?: number }) => (
  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={{ fontSize: size, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{children}</Text>
);
/**
 * Número dentro do arco: UM tamanho fixo em todos os cards (Rod, 2026-12-09), peso 600, sem encolher por card.
 * 25 × escala = o maior em que o valor mais longo ("12.072" de passos) cabe no miolo do arco do card pequeno
 * (arco de 120 px no card pequeno, escala 1; medido na moldura). Pressão usa duas linhas (119 / 80), no mesmo tamanho.
 */
const ARC_FONT = 25;
const ArcNum = ({ children, k = 1 }: { children: string; k?: number }) => {
  // Pressão ("125/77") encolhe para caber no miolo do arco (~64 px × escala; no Android "125/77" em 25 px passava de 90 e vazava
  // à esquerda, print do Rod 12/12). Os outros valores ficam no tamanho único.
  const em = [...children].reduce((a, ch) => a + (/[0-9]/.test(ch) ? 0.62 : ch === '/' ? 0.4 : 0.3), 0);
  const fs = children.includes('/') ? ARC_FONT * k * Math.min(1, 64 / (em * ARC_FONT)) : ARC_FONT * k;
  return (
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ maxWidth: 84 * k, fontSize: fs, lineHeight: Math.round(fs * 1.15), fontWeight: '600', letterSpacing: -0.3, color: colors.text, fontVariant: ['tabular-nums'] }}>{children}</Text>
  );
};
const Unit = ({ children, size = 14 }: { children?: string; size?: number }) => (children ? <Text style={{ fontSize: size, color: colors.muted, fontWeight: '600' }}>{` ${children}`}</Text> : null);
const Head = ({ s, short, onPress }: { s: WSpec; short?: boolean; onPress?: boolean }) => (
  // A data ("7 de dez.") vai embaixo do título: na mesma linha ela espremia o título do card médio até partir a palavra ("Pres são").
  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
    <Ionicons name={s.icon} size={16} color={s.color} style={{ marginTop: 1 }} />
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, fontWeight: '600', color: colors.muted }}>{short ? s.short ?? s.label : s.label}</Text>
      {!!s.asOf && <PlainText numberOfLines={1} style={{ fontSize: 11, lineHeight: 15, color: colors.muted }}>{s.asOf}</PlainText>}
    </View>
    {!!s.estimate && <Text numberOfLines={1} style={{ flexShrink: 0, fontSize: 11, fontWeight: '700', color: colors.muted, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 4 }}>Estimate</Text>}
    {onPress && <Ionicons name="chevron-forward" size={14} color={colors.faint} style={{ marginTop: 2 }} />}
  </View>
);
const Status = ({ s }: { s: WSpec }) =>
  s.status ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Dot c={s.status.color} />
      <Text numberOfLines={2} style={{ flexShrink: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>{s.status.text}</Text>
    </View>
  ) : s.sub ? <Text numberOfLines={2} style={{ fontSize: 13, fontWeight: '600', color: colors.muted }}>{s.sub}</Text> : null;
/** Linha pequena dos sinais vitais: "típico 53–65 · +3 vs média". */
const VitalLine = ({ s }: { s: WSpec }) =>
  s.vital ? (
    <Text numberOfLines={2} style={{ fontSize: 11, color: colors.muted }}>
      {`${tr('typical')} ${s.vital.range} · ${s.vital.diff === tr('steady') ? s.vital.diff : `${s.vital.diff} ${tr('vs avg')}`}`}
    </Text>
  ) : null;

/** Cores que o widget usa, para a legenda: as da própria métrica ou, sem elas, a cor principal, a meta e a faixa usual. */
export function legendOf(s: WSpec): { c: string; l: string; v?: string }[] {
  if (s.legend?.length) return s.legend;
  const out: { c: string; l: string; v?: string }[] = [{ c: s.color, l: s.label }];
  const ser = s.series as { goal?: number; band?: unknown } | undefined;
  if (ser?.goal != null || s.goalText) out.push({ c: colors.faint, l: tr('Goal') });
  if (ser?.band) out.push({ c: `${s.color}55`, l: tr('Usual range') });
  if (s.series?.kind === 'range') out.splice(0, 1, { c: s.series.colorHi, l: tr('Systolic') }, { c: s.series.colorLo, l: tr('Diastolic') });
  return out;
}
/** Legenda embaixo do widget (ajuste "Mostrar legenda", que todo widget tem). */
export function LegendList({ items }: { items: { c: string; l: string; v?: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
      {items.map((x, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: x.c }} />
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{x.l}</Text>
        </View>
      ))}
    </View>
  );
}

/** O widget, em qualquer das variações. `legend` = mostra a legenda das cores embaixo. */
/**
 * Dia sem leitura (Rod, 15/12: todo widget fica no painel, com ou sem dado): em TODAS as variações, só "–" e "Sem dados",
 * no lugar do estado; sem unidade, marcador, faixa típica, legenda nem gráfico, para não parecer quebrado nem dado inventado.
 */
export const noDataSpec = (s: WSpec): WSpec => ({
  label: s.label, short: s.short, icon: s.icon, color: s.color, estimate: s.estimate, // arco cinza, sem faixas coloridas
  value: '–', sub: tr('No data'), noData: true,
});
export function Widget({ spec: s0, variant, onPress, onLongPress, style, testID, legend }: { spec: WSpec; variant: number; onPress?: () => void; onLongPress?: () => void; style?: StyleProp<ViewStyle>; testID?: string; legend?: boolean }) {
  const s = s0.noData ? noDataSpec(s0) : s0;
  const card: ViewStyle = { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, minWidth: 0 };
  // dia sem a informação não mostra gráfico (Rod, 14/12)
  const ser = s.noData ? undefined : s.series;
  // Variações que já desenham a legenda (5 e 9) não repetem
  const extraLegend = legend && !(s.legend?.length && (variant === 5 || variant === 9)) ? <LegendList items={legendOf(s)} /> : null;
  const wrap = (kids: React.ReactNode, extra?: ViewStyle) => (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={380} disabled={!onPress && !onLongPress} testID={testID} style={[card, extra, style]}>{kids}{extraLegend}</Pressable>
  );
  // k = escala do medidor (1 = padrão; o card médio usa 0,82, mais compacto)
  const center = (extra?: ViewStyle, k = 1) => (
    <View style={{ alignItems: 'center', ...extra }}>
      <View style={{ width: 120 * k, height: 100 * k }}>
        <Arc frac={s.frac} zones={s.zones} color={s.arcColor ?? s.color} marker={s.marker} size={k} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 20 * k, height: 60 * k, alignItems: 'center', justifyContent: 'center' }}>
          {/* Pressão numa linha só (119/80), como os outros: em duas linhas o número subia sobre o arco */}
          <ArcNum k={k}>{s.value2 ? `${s.value}/${s.value2}` : s.value}</ArcNum>
          {!!s.unit && <Text style={{ fontSize: 12, color: colors.muted, marginTop: -2 }}>{s.unit}</Text>}
        </View>
      </View>
    </View>
  );
  // 6: arco de progresso (trilho cinza + valor na cor do estado), sem faixas
  const progress = () => (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: 120, height: 100 }}>
        <Arc frac={s.frac} color={s.arcColor ?? s.color} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 20, height: 60, alignItems: 'center', justifyContent: 'center' }}><ArcNum>{s.value}</ArcNum></View>
      </View>
    </View>
  );
  // 7: arco dividido pelo tempo em cada estado
  const distArc = (size = 1) => {
    const t = (s.dist ?? []).reduce((a, x) => a + x.v, 0);
    let acc = 0;
    const zones = t > 0 ? (s.dist ?? []).filter((x) => x.v > 0).map((x) => { acc += x.v / t; return { to: acc, color: x.color }; }) : undefined;
    return (
      <View style={{ width: 120 * size, height: 100 * size }}>
        <Arc frac={zones ? undefined : 0} zones={zones} color={s.color} size={size} noMarker />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 20 * size, height: 60 * size, alignItems: 'center', justifyContent: 'center' }}><ArcNum k={size}>{s.value}</ArcNum></View>
      </View>
    );
  };
  // Variações sem linha de estado ganham "Sem dados" embaixo do medidor quando não há leitura
  const noLine = s.noData ? <Status s={s} /> : null;
  if (variant === 6) return wrap(<><Head s={s} short onPress={!!onPress} />{progress()}{noLine}</>, { minHeight: 168 });
  if (variant === 7) return wrap(<><Head s={s} short onPress={!!onPress} /><View style={{ alignItems: 'center' }}>{distArc()}</View>{noLine}</>, { minHeight: 168 });
  if (variant === 8) return wrap(<>
    <Head s={s} short onPress={!!onPress} />
    <Text numberOfLines={1}><Big size={32}>{s.value}</Big><Unit>{s.unit}</Unit></Text>
    <Status s={s} />
    <View style={{ marginTop: 'auto' }}>{ser && <WChart s={ser} color={s.color} height={30} labels={false} />}</View>
  </>, { minHeight: 168 });
  if (variant === 9) return wrap(<>
    <Head s={s} onPress={!!onPress} />
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View style={{ width: 120, height: 100 }}>
        <Arc frac={s.frac} zones={s.zones} color={s.arcColor ?? s.color} marker={s.marker} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 20, height: 60, alignItems: 'center', justifyContent: 'center' }}><ArcNum>{s.value}</ArcNum></View>
      </View>
      <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
        {(s.legend ?? []).map((x, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Dot c={x.c} /><Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: colors.muted }}>{x.l}</Text>
            <PlainText numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{x.v}</PlainText>
          </View>
        ))}
        {!!s.legendNote && <PlainText numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>{s.legendNote}</PlainText>}
        {noLine}
      </View>
    </View>
    {ser && <WChart s={ser} color={s.color} height={56} />}
  </>);
  if (variant === 1) return wrap(<>{<Head s={s} short onPress={!!onPress} />}{center()}{noLine}</>, { minHeight: 168 });
  // 2 = card médio do painel, compacto (Rod, 2026-12-09): medidor menor, menos espaço e gráfico mais baixo
  if (variant === 2) return wrap(<>
    <Head s={s} short onPress={!!onPress} />
    {center(undefined, 1)}
    <Status s={s} />
    <VitalLine s={s} />
    {/* Gráfico preso ao pé do card: com a dupla na mesma altura, os gráficos ficam alinhados */}
    {ser && <View style={{ marginTop: 'auto' }}><WChart s={ser} color={s.color} height={32} /></View>}
  </>, { padding: 12, gap: 6 });
  const line = s.valueLine ?? s.value;
  if (variant === 3) return wrap(<>
    <Head s={s} short onPress={!!onPress} />
    {/* Valor longo (118/76) sem unidade e menor, para não cortar em meia largura */}
    {s.valueLine ? <Big size={28}>{line}</Big> : <Text numberOfLines={1}><Big size={32}>{s.value}</Big><Unit>{s.unit}</Unit></Text>}
    {s.goalText ? <Text style={{ fontSize: 13, color: colors.muted }}>{s.goalText}</Text> : <Status s={s} />}
    <VitalLine s={s} />
    <View style={{ marginTop: 'auto' }}>
      {s.bar || s.seg || (s.frac != null && !s.zones) ? <Track color={s.color} frac={s.frac} bar={s.bar} seg={s.seg} /> : ser ? <WChart s={ser} color={s.color} height={30} labels={false} /> : null}
    </View>
  </>, { minHeight: 168 });
  if (variant === 4) return wrap(
    <>
      <Head s={s} onPress={!!onPress} />
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-end' }}>
        <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
          <Text numberOfLines={1}><Big size={32}>{line}</Big><Unit>{s.at ?? s.unit}</Unit></Text>
          {s.goalText ? <Text style={{ fontSize: 13, color: colors.muted }}>{s.goalText}</Text> : <Status s={s} />}
          <VitalLine s={s} />
          {s.bar || s.seg || (s.frac != null && !s.zones) ? <Track color={s.color} frac={s.frac} bar={s.bar} seg={s.seg} /> : null}
        </View>
        {ser && <View style={{ flex: 1.2, minWidth: 0 }}><WChart s={ser} color={s.color} height={78} /></View>}
      </View>
    </>,
  );
  return wrap(
    <>
      <Head s={s} onPress={!!onPress} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
        <Text numberOfLines={1}><Big size={34}>{line}</Big><Unit>{s.unit}</Unit>{s.goalText ? <Text style={{ fontSize: 14, color: colors.muted }}>{`  ${s.goalText}`}</Text> : null}</Text>
        {/* Stat sem rótulo é cópia do valor grande: não repete ao lado dele (cortava a FC em 3 colunas de ~42 px) */}
        {s.stats?.slice(0, 3).filter((x) => x.l !== '').map((x, i) => (
          <View key={i} style={{ minWidth: 0, flexShrink: i === 0 ? 0 : 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{x.v}</Text>
            <Text numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>{x.l}</Text>
          </View>
        ))}
        <View style={{ flex: 1 }} />
        {(s.status || s.noData) && <View style={{ flexShrink: 1, minWidth: 0 }}><Status s={s} /></View>}
      </View>
      {(s.bar || s.seg || (s.frac != null && !s.zones)) && <Track color={s.color} frac={s.frac} bar={s.bar} seg={s.seg} />}
      {!!s.legend?.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 4, marginTop: 4 }}>
          {s.legend.map((x, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, width: '46%' }}>
              {/* Até 2 linhas: "Estresse moderado" não cabe em meia coluna ao lado de "0h 00m" */}
              <Dot c={x.c} /><Text numberOfLines={2} style={{ flex: 1, fontSize: 13, color: colors.muted }}>{x.l}</Text>
              <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{x.v}</Text>
            </View>
          ))}
        </View>
      )}
      {ser && <View style={{ marginTop: 6 }}><WChart s={ser} color={s.color} height={110} /></View>}
      {(!!s.stats?.[3] || !!s.vital) && (
        <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 12 }}>
          {[...(s.stats ?? []).slice(3), ...(s.vital ? [{ v: s.vital.range, l: tr('Typical range') }, { v: s.vital.diff, l: tr('vs 14-day average') }] : [])].map((x, i) => (
            <View key={i} style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{x.v}</Text>
              <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{x.l}</Text>
            </View>
          ))}
        </View>
      )}
    </>,
  );
}

export const isWide = (variant: number) => variant >= 4;
export { fmtNum };
