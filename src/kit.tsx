/**
 * Peças visuais da seção Saúde (todas as telas `src/app/health/*` usam estas).
 * Cores por métrica são fixas (iguais no claro e no escuro, como nos apps de saúde); fundo/texto vêm do tema.
 */
import { Ionicons } from '@expo/vector-icons';
import { Fragment, useRef, useState, type ReactNode } from 'react';
import { niceScale, dayAxis, pctAxis } from './core/axis';
import { GAP_MS, nightShape } from './core/night';
import { GAP, upToNow } from './core/gaps';
import { axisLabels } from './core/axis';
import { pctOfGoal } from './core/indicators';
import { PanResponder, Platform, Pressable, View, type GestureResponderEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G as SvgG, Line, LinearGradient, Path, Polyline, Rect, Stop } from 'react-native-svg';
import { PlainText, Text } from './host';
import { locale, tr, weekdayShort } from './host';
import type { SleepSeg } from './health';
import { colors, radius } from './host';

export const MC = {
  sleep: '#8E7CF0', deep: '#4B3FD6', rem: '#B49CFF', light: '#7FA8FF', awake: '#FF9F5A',
  // Mover e Exercício nas cores do Reps (2026-11-23): o trio vermelho/verde-limão/azul-claro era o dos Activity Rings da Apple
  heart: '#FF375F', hrv: '#30D158', move: '#F97316', exercise: '#9B51E0', stand: '#1EEAEF',
  steps: '#0A84FF', calories: '#FF9F0A', distance: '#5AC8FA', floors: '#BF5AF2',
  spo2: '#64D2FF', resp: '#66D4CF', vo2: '#FF6482', weight: '#AC8E68', fat: '#FFD60A',
  // FC do dia em 3 linhas (Rod, 2026-12-09): mínima, média, máxima
  hrMin: '#0A84FF', hrAvg: '#FF9F0A', hrMax: '#FF375F',
  bpSys: '#E5484D', bpDia: '#3B82F6', bp: '#22C55E',
  stress: '#22C55E', pai: '#1E6BF0', water: '#0EA5E9', bodyGood: '#22C55E', hydration: '#29B6F6', distanceGoal: '#F0A23A', healthApp: '#FF2D55',
} as const;
/** Status de uma leitura: dentro do normal / fora no sentido ruim. */
export const STATUS_COLOR = { ok: '#22C55E', warn: '#F59E0B' } as const;
/** Escala de 5 níveis (Baixo → Excelente), ex.: VO₂ máx. */
export const LEVEL_COLORS = ['#FF453A', '#FF9F0A', '#FFD60A', '#30D158', '#0A84FF'] as const;
/** Zonas de FC 1 a 5. */
export const ZONE_COLORS = ['#5AC8FA', '#30D158', '#FFD60A', '#FF9F0A', '#FF375F'] as const;
export type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Número no formato do idioma do app (1.234 / 1,5 em português). `digits` = casas decimais fixas. */
export const fmtNum = (v: number | null | undefined, digits = 0) =>
  v == null || !isFinite(v) ? '–' : v.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** X do toque dentro do elemento: `locationX` no celular; na web o clique chega como MouseEvent (`offsetX`). */
export const touchX = (e: { nativeEvent: unknown }) => {
  const n = e.nativeEvent as { locationX?: number; offsetX?: number };
  return n.locationX ?? n.offsetX ?? 0;
};

/** Anel de progresso (0..1+, passa de 1 dá a volta com sombra mais forte). */
export function Ring({ value, size = 120, stroke = 12, color, track, children }: { value: number; size?: number; stroke?: number; color: string; track?: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, value);
  const first = Math.min(1, v);
  const extra = v > 1 ? Math.min(1, v - 1) : 0;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track ?? color + '33'} strokeWidth={stroke} fill="none" />
        {first > 0 && <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * first} ${c}`} />}
        {extra > 0 && <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeOpacity={0.6} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * extra} ${c}`} />}
      </Svg>
      {children}
    </View>
  );
}

/** Anéis CONCÊNTRICOS (2026-12-04, pedido do Rodrigo, referência: print do cartão de atividade do Google/Fitbit):
 * o 1º anel é o de fora. Cada um começa no topo com a ponta redonda e leva o ícone da meta nessa ponta.
 * Cores são as do Reps (Mover laranja, Exercício roxo, Passos azul), não as da Apple. `size` = diâmetro total. */
export function ActivityRings({ rings, size = 132, icons }: { rings: { value: number; color: string }[]; size?: number; icons?: IconName[] }) {
  const n = Math.max(1, rings.length);
  const gap = Math.max(2, size * 0.025);
  const stroke = Math.max(5, (size / 2 - gap * (n - 1)) / (n + 1.6));
  const cx = size / 2;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        {rings.map((r, i) => {
          const rad = size / 2 - stroke / 2 - i * (stroke + gap);
          const c = 2 * Math.PI * rad;
          const v = Math.max(0, r.value);
          const first = Math.min(1, v);
          return (
            <Fragment key={i}>
              <Circle cx={cx} cy={cx} r={rad} stroke={r.color} strokeOpacity={0.2} strokeWidth={stroke} fill="none" />
              {first > 0 && <Circle cx={cx} cy={cx} r={rad} stroke={r.color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${Math.max(0.01, c * first)} ${c}`} />}
            </Fragment>
          );
        })}
      </Svg>
      {icons && rings.map((r, i) => icons[i] && (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: cx - stroke / 2, top: i * (stroke + gap), width: stroke, height: stroke, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icons[i]} size={Math.round(stroke * 0.68)} color="#fff" />
        </View>
      ))}
    </View>
  );
}

export type RingItem = { id: string; label: string; color: string; icon: IconName; value: number | undefined; goal: number; unit?: string };

/** Cartão de atividade como no print: anéis concêntricos à esquerda; à direita, uma linha por meta
 * (ícone + nome, "valor / meta" e % da meta) separadas por uma linha fina. */
export function ActivityPanel({ items, size = 150 }: { items: RingItem[]; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <ActivityRings size={size} icons={items.map((x) => x.icon)} rings={items.map((x) => ({ value: (x.value ?? 0) / Math.max(1, x.goal), color: x.color }))} />
      <View style={{ flex: 1, minWidth: 0 }}>
        {items.map((x, i) => {
          const pct = pctOfGoal(x.value, x.goal); // para BAIXO: 99,5% não vira "100%"
          return (
            <View key={x.id} style={{ paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={x.icon} size={22} color={x.color} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: x.color }}>{x.label}</Text>
                {/* número nunca cortado (regra do Rod): valor numa linha, meta embaixo (quebra em vez de "…") */}
                <PlainText style={{ fontSize: 16, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtNum(x.value)}</PlainText>
                <PlainText style={{ fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{`/ ${fmtNum(x.goal)}${x.unit ? ` ${tr(x.unit)}` : ''}`}</PlainText>
              </View>
              {pct != null && <Text style={{ fontSize: 12, fontWeight: '700', color: pct >= 100 ? colors.success : colors.muted, fontVariant: ['tabular-nums'] }}>{`${fmtNum(pct)}%`}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Seta com variação contra a média (verde = melhor, vermelho = pior; `higherIsBetter` define o sentido). */
export function Delta({ diff, unit = '', higherIsBetter = true, digits = 0 }: { diff: number | null | undefined; unit?: string; /** null = neutro (subir não é bom nem ruim, ex.: peso): cinza. */ higherIsBetter?: boolean | null; digits?: number }) {
  if (diff == null || !isFinite(diff)) return null;
  const round = Math.round(Math.abs(diff) * 10 ** digits) / 10 ** digits;
  if (round === 0) return <Text style={{ fontSize: 12, color: colors.muted }}>= {tr('avg')}</Text>;
  const tone = higherIsBetter == null ? colors.muted : diff > 0 === higherIsBetter ? colors.success : colors.danger;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Ionicons name={diff > 0 ? 'arrow-up' : 'arrow-down'} size={12} color={tone} />
      <PlainText style={{ fontSize: 12, color: tone, fontVariant: ['tabular-nums'] }}>{fmtNum(round, digits)}{unit}</PlainText>
    </View>
  );
}

/** Cartão de indicador (grade de KPIs). */
export function KpiTile({ icon, color, label, value, unit, sub, delta, onPress, onLongPress, testID, style, fill = true }: {
  fill?: boolean; icon: IconName; color: string; label: string; value: string; unit?: string; sub?: string; delta?: React.ReactNode; onPress?: () => void; onLongPress?: () => void; testID?: string; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={380} disabled={!onPress && !onLongPress} testID={testID} style={[fill ? { flex: 1 } : null, { minWidth: 0, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 6 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name={icon} size={16} color={color} />
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flex: 1, fontSize: 13, fontWeight: '600', color }}>{label}</Text>
        {onPress && <Ionicons name="chevron-forward" size={14} color={colors.faint} />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 24, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
        {!!unit && <Text style={{ fontSize: 13, color: colors.muted }}>{unit}</Text>}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 16 }}>
        {!!sub && <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: colors.muted }}>{sub}</Text>}
        {delta}
      </View>
    </Pressable>
  );
}

/** Grade de 2 colunas para `KpiTile`. */
export function KpiGrid({ children }: { children: React.ReactNode[] }) {
  const items = children.filter(Boolean);
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={{ gap: 10 }}>
      {rows.map((r, i) => <View key={i} style={{ flexDirection: 'row', gap: 10 }}>{r}{r.length === 1 && <View style={{ flex: 1 }} />}</View>)}
    </View>
  );
}

/** Períodos das telas de saúde (o histórico acumula no aparelho: ver `HISTORY_DAYS` em lib/health.ts). */
export type RangeId = '7' | '30' | '90' | '180';
export const RANGE_OPTIONS: { id: RangeId; label: string }[] = [
  { id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: '90', label: '90 days' }, { id: '180', label: '180 days' },
];
export const rangeLabel = (r: RangeId) => `Last ${r} days`;

/** Abas de período (7 dias / 30 dias / 90 dias / 180 dias). */
export function RangeTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.md, padding: 3, gap: 3 }}>
      {options.map((o) => (
        <Pressable key={o.id} onPress={() => onChange(o.id)} style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: radius.sm, backgroundColor: o.id === value ? colors.bg : 'transparent' }}>
          <Text style={{ fontSize: 13, fontWeight: o.id === value ? '700' : '500', color: o.id === value ? colors.text : colors.muted }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Número grande do topo das telas (peça única, Rod 2026-12-09): 34 nas telas de uma métrica, 28 nas telas que juntam várias
 * (Sono, Coração, Atividade). Peso 800, unidade 14 em cinza ao lado.
 */
export function BigNum({ value, unit, size = 'detail', color }: { value: string; unit?: string; size?: 'detail' | 'summary'; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
      <PlainText numberOfLines={1} style={{ fontSize: size === 'detail' ? 34 : 28, fontWeight: '800', color: color ?? colors.text, fontVariant: ['tabular-nums'] }}>{value}</PlainText>
      {!!unit && <Text numberOfLines={1} style={{ fontSize: 14, color: colors.muted }}>{unit}</Text>}
    </View>
  );
}

/** Rótulo em cima, valor 18/800 e complemento curto ao lado (ex.: Prontidão 72 · Treine normalmente). */
export function LabeledValue({ label, value, unit }: { label: string; value?: string; unit: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <PlainText numberOfLines={1} style={{ fontSize: 18, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{value ?? '–'}</PlainText>
        {!!value && !!unit && <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: colors.muted }}>{unit}</Text>}
      </View>
    </View>
  );
}

/** Mín. · Média · Máx. (peça única do dia, da noite e do período, sempre nesta ordem). Valores já formatados; sem dado = "–". */
export function MinAvgMax({ min, avg, max, unit = '', testID }: { min?: string; avg?: string; max?: string; unit?: string; testID?: string }) {
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6 }}>
      {([['arrow-down', 'Lowest', min], ['pulse', 'Average', avg], ['arrow-up', 'Highest', max]] as const).map(([ic, l, v], i) => (
        <View key={l} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Ionicons name={ic} size={12} color={colors.muted} />
            <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{l}</Text>
          </View>
          <PlainText numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{v ?? '–'}{v != null && unit ? ` ${unit}` : ''}</PlainText>
        </View>
      ))}
    </View>
  );
}

/** Chips "Relacionados" do fim das telas de métrica: fundo de superfície, 44 de altura (toque), seta ›. */
export function RelatedChips({ items, onPick }: { items: { id: string; title: string; icon: IconName; color: string }[]; onPick: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <>
      <HTitle title="Related" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {items.map((r) => (
          <Pressable key={r.id} testID={`metric-related-${r.id}`} onPress={() => onPick(r.id)}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.surface }}>
            <Ionicons name={r.icon} size={16} color={r.color} />
            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>{r.title}</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.muted} />
          </Pressable>
        ))}
      </View>
    </>
  );
}

/** Título de bloco dentro das telas de saúde. */
export function HTitle({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{title}</Text>
      {right}
    </View>
  );
}

/** Cartão com fundo de superfície. */
export function HCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }, style]}>{children}</View>;
}

export type TrendPoint = { label: string; value: number | null | undefined;
  /** Barra empilhada: partes de baixo para cima (somam `value`), cada uma com a sua cor (ex.: estágios do sono). */
  parts?: { value: number; color: string }[] };
/**
 * Tendência por dia: barras (`bar`) ou linha (`line`). Valores ausentes ficam vazios (sem zero falso).
 * `goal` desenha a linha tracejada da meta; `avg` mostra a média no rodapé; toque numa barra mostra o valor.
 */
export function TrendChart({ data, kind = 'bar', color, height = 140, goal, band, format = (v) => String(Math.round(v)), unit = '' }: {
  data: TrendPoint[]; kind?: 'bar' | 'line'; color: string; height?: number; goal?: number;
  /** Faixa típica sombreada [mín, máx] (ex.: a média ±10% do usuário, ou 95–100% de SpO2). */
  band?: [number, number];
  format?: (v: number) => string; unit?: string;
}) {
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const n = data.length;
  const z = useTimeZoom(0, Math.max(1, n), w, Math.min(n, 7)); // pinça até 7 dias na tela
  const vals = data.map((d) => d.value).filter((v): v is number => typeof v === 'number' && isFinite(v));
  if (!vals.length) return <Text style={{ color: colors.muted, textAlign: 'center', paddingVertical: 30 }}>No data yet</Text>;
  const top = Math.max(...vals, goal ?? 0, band ? band[1] : 0);
  const bottom = kind === 'line' ? Math.min(...vals, band ? band[0] : Infinity) : 0;
  const lo = kind === 'line' ? bottom - (top - bottom || 1) * 0.15 : 0;
  const hi = top + (top - lo || 1) * 0.08;
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const slot = w / Math.max(1e-6, z.vb - z.va);
  const sx = (i: number) => (i - z.va) * slot; // início da vaga do dia i
  const first = Math.max(0, Math.floor(z.va)), last = Math.min(n - 1, Math.ceil(z.vb) - 1);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const shown = sel != null ? data[sel] : null;
  return (
    <View>
      {z.view && <ZoomReset text={`${data[first]?.label} – ${data[last]?.label} · ${tr('Show all')}`} onPress={z.reset} />}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, minHeight: 18 }}>
        <Text style={{ fontSize: 12, color: colors.muted }}>{shown ? shown.label : `${tr('Avg')} ${format(mean)}${unit}`}</Text>
        {shown && <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{shown.value != null ? `${format(shown.value)}${unit}` : '–'}</Text>}
      </View>
      <ZoomArea
        handlers={z.handlers}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onPress={(e) => { if (!w) return; const i = Math.min(n - 1, Math.max(0, Math.floor(z.va + touchX(e) / slot))); setSel(sel === i ? null : i); }}
        style={{ height, overflow: 'hidden' }}
      >
        {w > 0 && (
          <View style={{ pointerEvents: 'none' }}>
          <Svg width={w} height={height}>
            {[0.25, 0.5, 0.75].map((f) => <Line key={f} x1={0} x2={w} y1={height * f} y2={height * f} stroke={colors.border} strokeWidth={1} />)}
            {band && <Rect x={0} width={w} y={y(band[1])} height={Math.max(1, y(band[0]) - y(band[1]))} fill={color} opacity={0.12} />}
            {kind === 'bar'
              ? data.map((d, i) => (d.value != null && isFinite(d.value) && d.parts?.length ? (() => {
                let acc = 0;
                const tot = d.parts.reduce((a, p) => a + p.value, 0) || 1;
                return d.parts.map((p, k) => {
                  const v0 = (acc / tot) * d.value!, v1 = ((acc += p.value) / tot) * d.value!;
                  const bx = sx(i) + slot * 0.18, bw = slot * 0.64, top = y(v1), bot = y(v0), op = sel == null || sel === i ? 1 : 0.35;
                  const r = Math.min(4, slot * 0.25, bw / 2);
                  // mesmo canto arredondado das barras simples: só no topo da coluna (e embaixo, na 1ª parte)
                  const rt = k === d.parts!.length - 1 ? Math.min(r, bot - top) : 0, rb = k === 0 ? Math.min(r, bot - top - rt) : 0;
                  return <Path key={`${i}-${k}`} fill={p.color} opacity={op} d={`M${bx},${top + rt} Q${bx},${top} ${bx + rt},${top} L${bx + bw - rt},${top} Q${bx + bw},${top} ${bx + bw},${top + rt} L${bx + bw},${bot - rb} Q${bx + bw},${bot} ${bx + bw - rb},${bot} L${bx + rb},${bot} Q${bx},${bot} ${bx},${bot - rb} Z`} />;
                });
              })() : d.value != null && isFinite(d.value) ? (
                <Rect key={i} x={sx(i) + slot * 0.18} width={slot * 0.64} y={y(d.value)} height={Math.max(2, height - y(d.value))} rx={Math.min(4, slot * 0.25)} fill={color} opacity={sel == null || sel === i ? 1 : 0.35} />
              ) : null))
              : (() => {
                const pts = data.map((d, i) => (d.value != null && isFinite(d.value) ? `${sx(i) + slot / 2},${y(d.value)}` : null)).filter(Boolean).join(' ');
                return (
                  <>
                    <Polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                    {(last - first) <= 60 && data.map((d, i) => (d.value != null && isFinite(d.value) && i >= first && i <= last ? <Circle key={i} cx={sx(i) + slot / 2} cy={y(d.value)} r={sel === i ? 5 : (last - first) > 14 ? 2 : 3.5} fill={color} /> : null))}
                  </>
                );
              })()}
            {goal != null && <Line x1={0} x2={w} y1={y(goal)} y2={y(goal)} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1.5} strokeDasharray="5 5" />}
          </Svg>
          </View>
        )}
      </ZoomArea>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <Text style={{ color: colors.muted, fontSize: 11 }}>{data[first]?.label}</Text>
        {goal != null && <Text style={{ color: colors.muted, fontSize: 11 }}>- - {tr('Target')} {format(goal)}{unit}</Text>}
        {goal == null && band && <Text style={{ color: colors.muted, fontSize: 11 }}>▮ {tr('Typical range')} {format(band[0])}–{format(band[1])}{unit}</Text>}
        <Text style={{ color: colors.muted, fontSize: 11 }}>{data[last]?.label}</Text>
      </View>
    </View>
  );
}

export const STAGE_LABEL: Record<SleepSeg['s'], string> = { awake: 'Awake', rem: 'REM', light: 'Light sleep', deep: 'Deep' }; // 'Light' sozinho já é "Claro" (tema) no dicionário
export const STAGE_COLOR: Record<SleepSeg['s'], string> = { awake: MC.awake, rem: MC.rem, light: MC.light, deep: MC.deep };

const STAGE_ROW: Record<SleepSeg['s'], number> = { awake: 0, rem: 1, light: 2, deep: 3 };

/** Curva suave (Catmull-Rom → Bézier) pelos pontos. */
const smooth = (pts: [number, number][]) => {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
};

/**
 * Hipnograma: estágios da noite em degraus ligados, com a frequência cardíaca ou o SpO2 por cima (um por vez, escala à
 * direita, média tracejada, mínima/média/máxima embaixo). Toque mostra o estágio e o horário. Layout pedido pelo Rod (2026-12-09).
 */
export function Hypnogram({ segs, height = 170, hr, spo2, spo2Pts, range, activity, startWith, showSpan = true }: {
  segs: SleepSeg[]; height?: number; hr?: { t: number; bpm: number }[]; spo2?: number; spo2Pts?: { t: number; v: number }[];
  /** Janela fixa [início, fim] (card 24 horas); sem isso, da primeira à última fase do sono. */
  range?: [number, number];
  /** Passos por hora ({ t = início da hora, v }): barras laranja no pé do gráfico, com o botão Atividade. */
  activity?: { t: number; v: number }[];
  /** Linha já ligada ao abrir. */
  startWith?: 'hr' | 'o2';
  /** Mostra a linha "23:10 – 07:05 · 7h 55m" em cima (o card 24 horas tem o seu próprio subtítulo). */
  showSpan?: boolean;
}) {
  const [w, setW] = useState(0);
  const [ov, setOv] = useState<'hr' | 'o2' | null>(startWith ?? null);
  const [act, setAct] = useState(true);
  const toggle = (k: 'hr' | 'o2') => setOv((x) => (x === k ? null : k));
  const [sel, setSel] = useState<SleepSeg | null>(null);
  // Zoom: janela visível [início, fim]; pinça com 2 dedos amplia em volta do centro, 1 dedo arrasta quando ampliado
  const [view, setView] = useState<[number, number] | null>(null);
  const g = useRef({ a: 0, b: 0, w: 0, v0: [0, 0] as [number, number], d0: 0, c0: 0, x0: 0, mode: '' as '' | 'pinch' | 'pan' });
  const a = range ? range[0] : segs.length ? Math.min(...segs.map((s) => s.a)) : 0, b = range ? range[1] : segs.length ? Math.max(...segs.map((s) => s.b)) : 1;
  const va = view?.[0] ?? a, vb = view?.[1] ?? b;
  g.current.a = a; g.current.b = b; g.current.w = w;
  const clampView = (lo: number, hi: number): [number, number] | null => {
    const G = g.current, full = G.b - G.a, len = Math.max(15 * 60e3, Math.min(full, hi - lo)); // no máximo 15 min na tela
    if (len >= full - 1000) return null;
    let s0 = Math.max(G.a, Math.min(lo, G.b - len));
    return [s0, s0 + len];
  };
  const touches = (e: GestureResponderEvent) => e.nativeEvent.touches as unknown as { locationX: number; pageX: number }[];
  const pr = useRef(PanResponder.create({
    onStartShouldSetPanResponder: (e) => touches(e).length >= 2,
    onStartShouldSetPanResponderCapture: (e) => touches(e).length >= 2,
    onMoveShouldSetPanResponderCapture: (e) => touches(e).length >= 2,
    onMoveShouldSetPanResponder: (e, gs) => touches(e).length >= 2 || (!!g.current.v0 && viewRef.current != null && Math.abs(gs.dx) > 6 && Math.abs(gs.dx) > Math.abs(gs.dy)),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const G = g.current, t = touches(e), v = viewRef.current ?? [G.a, G.b];
      G.v0 = v;
      if (t.length >= 2) { G.mode = 'pinch'; G.d0 = Math.abs(t[0].pageX - t[1].pageX) || 1; G.c0 = (t[0].pageX + t[1].pageX) / 2; }
      else { G.mode = 'pan'; G.x0 = t[0]?.pageX ?? 0; }
    },
    onPanResponderMove: (e, gs) => {
      const G = g.current, t = touches(e), [v0a, v0b] = G.v0, len0 = v0b - v0a;
      if (!G.w) return;
      if (t.length >= 2) {
        if (G.mode !== 'pinch') { G.mode = 'pinch'; G.d0 = Math.abs(t[0].pageX - t[1].pageX) || 1; G.c0 = (t[0].pageX + t[1].pageX) / 2; G.v0 = viewRef.current ?? [G.a, G.b]; return; }
        const d = Math.abs(t[0].pageX - t[1].pageX) || 1, len = len0 * (G.d0 / d);
        const fx = Math.max(0, Math.min(1, (t[0].locationX + t[1].locationX) / 2 / G.w));
        const center = v0a + fx * len0;
        setView(clampView(center - fx * len, center - fx * len + len));
      } else if (G.mode === 'pan' && viewRef.current) {
        const dt = (-gs.dx / G.w) * len0;
        setView(clampView(v0a + dt, v0b + dt));
      }
    },
    onPanResponderRelease: () => { g.current.mode = ''; },
  })).current;
  const viewRef = useRef<[number, number] | null>(null);
  viewRef.current = view;
  if (!segs.length && !range) return null;
  const span = Math.max(1, vb - va);
  // Com a atividade, o sono fica nos 3/4 de cima e as barras de passos numa faixa própria embaixo
  const hasAct = !!activity?.some((p) => p.v > 0);
  const actH = hasAct ? height * 0.24 : 0;
  const rowH = (height - actH) / 4;
  const barH = rowH * 0.62;
  const X = (t: number) => ((t - va) / span) * w;
  // Na web (mouse): Ctrl + roda ou pinça do trackpad também amplia
  const onWheel = (e: { ctrlKey?: boolean; deltaY: number; nativeEvent?: { offsetX?: number }; preventDefault?: () => void }) => {
    if (!e.ctrlKey || !w) return;
    e.preventDefault?.();
    const fx = Math.max(0, Math.min(1, (e.nativeEvent?.offsetX ?? w / 2) / w)), len = span * (e.deltaY > 0 ? 1.15 : 0.87), c = va + fx * span;
    setView(clampView(c - fx * len, c - fx * len + len));
  };
  const rowY = (st: SleepSeg['s']) => STAGE_ROW[st] * rowH + (rowH - barH) / 2;
  const hrPts = (hr ?? []).filter((p) => p.t >= a && p.t <= b).map((p) => ({ t: p.t, v: p.bpm }));
  const o2Pts = (spo2Pts ?? []).filter((p) => p.t >= a && p.t <= b);
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  const pick = (x: number) => {
    if (!w) return;
    const t = va + (Math.max(0, Math.min(w, x)) / w) * span;
    const hit = segs.find((s) => t >= s.a && t <= s.b) ?? null;
    setSel(hit && sel && hit.a === sel.a && hit.s === sel.s ? null : hit);
  };
  // Linha ligada: pontos, escala e cor
  const line = ov === 'hr' ? { pts: hrPts, ...dayAxis(hrPts.map((p) => p.v)), unit: 'bpm', color: '#EF4444' }
    : ov === 'o2' ? { pts: o2Pts, ...pctAxis(o2Pts.map((p) => p.v)), unit: '%', color: '#E57373' } : null;
  const Y = (v: number) => (line ? height - ((Math.max(line.lo, Math.min(line.hi, v)) - line.lo) / (line.hi - line.lo)) * height : 0);
  const vals = line?.pts.map((p) => p.v) ?? [];
  const stat = vals.length ? { min: Math.min(...vals), avg: vals.reduce((x, y) => x + y, 0) / vals.length, max: Math.max(...vals) } : null;
  const shape = line && w > 0 && line.pts.length > 1 ? nightShape(line.pts, ov === 'o2' ? GAP_MS.spo2 : GAP_MS.hr, X, Y, height, smooth) : [];
  // Horas cheias no eixo de baixo (de 2 em 2 se não couber)
  const hours: number[] = [];
  // Passo das marcas conforme o zoom: 15 min, 30 min, 1 h ou 2 h (o menor que deixa ~48 px entre elas)
  const stepMin = [15, 30, 60, 120, 180, 360].find((m) => w <= 0 || (w / (span / (m * 60e3))) >= 48) ?? 360;
  { const d0 = new Date(va); d0.setMinutes(Math.ceil(d0.getMinutes() / stepMin) * stepMin, 0, 0); let t = d0.getTime(); if (t <= va) t += stepMin * 60e3; while (t < vb) { hours.push(t); t += stepMin * 60e3; } }
  // Rótulos de hora pela regra única (core/axis): início e fim sempre, marca do meio só se não encostar (Rod, 15/12: "21:2200:00")
  const ticks = [va, ...hours, vb];
  const tickLabels = w > 0 ? axisLabels(ticks, X, w, 34) : [];
  const chip = (k: 'hr' | 'o2', icon: IconName, label: string, color: string) => (
    <Pressable onPress={() => toggle(k)} testID={k === 'hr' ? 'hypno-hr' : 'hypno-spo2'} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: ov === k ? color : colors.border, backgroundColor: ov === k ? color : 'transparent' }}>
      <Ionicons name={icon} size={16} color={ov === k ? '#fff' : color} /><Text style={{ fontSize: 13, fontWeight: '600', color: ov === k ? '#fff' : colors.text }}>{label}</Text>
    </Pressable>
  );
  const actPts = act ? (activity ?? []).filter((p) => p.v > 0 && p.t + 3600e3 > a && p.t < b) : [];
  const actMax = Math.max(1, ...actPts.map((p) => p.v));
  const actChip = (
    <Pressable onPress={() => setAct((x) => !x)} testID="hypno-activity" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: act ? MC.move : colors.border, backgroundColor: act ? MC.move : 'transparent' }}>
      <Ionicons name="flame-outline" size={16} color={act ? '#fff' : MC.move} /><Text style={{ fontSize: 13, fontWeight: '600', color: act ? '#fff' : colors.text }}>Activity</Text>
    </Pressable>
  );
  const AX = line ? 34 : 0;
  return (
    <View style={{ gap: 10 }}>
      {showSpan && <PlainText style={{ fontSize: 13, color: colors.muted }}>{clock(a)} – {clock(b)} · {Math.floor(span / 3600e3)}h {String(Math.round((span % 3600e3) / 60000)).padStart(2, '0')}m</PlainText>}
      {(hrPts.length > 1 || o2Pts.length > 1 || !!activity?.some((p) => p.v > 0)) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {hrPts.length > 1 && chip('hr', 'heart-outline', 'Heart rate', MC.heart)}
          {o2Pts.length > 1 && chip('o2', 'water-outline', 'SpO2', MC.spo2)}
          {!!activity?.some((p) => p.v > 0) && actChip}
        </View>
      )}
      {view && (
        <Pressable onPress={() => setView(null)} testID="hypno-zoom-reset" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name="contract-outline" size={14} color={colors.primary} />
          <PlainText style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>{clock(va)} – {clock(vb)} · {tr(range ? 'Show whole day' : 'Show whole night')}</PlainText>
        </Pressable>
      )}
      {sel && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: STAGE_COLOR[sel.s] }} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{STAGE_LABEL[sel.s]}</Text>
          <Text style={{ fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{clock(sel.a)}–{clock(sel.b)} · {Math.round((sel.b - sel.a) / 60000)} min</Text>
        </View>
      )}
      {/* Unidade da escala em cima da coluna dos números, fora do gráfico */}
      {line && <PlainText style={{ alignSelf: 'flex-end', width: AX, paddingLeft: 6, marginBottom: -2, fontSize: 11, fontWeight: '600', color: colors.muted }}>{line.unit}</PlainText>}
      <View style={{ flexDirection: 'row', marginTop: line ? 4 : 0 }}>
        <ZoomArea handlers={{ ...pr.panHandlers, ...(Platform.OS === 'web' ? { onWheel } : {}) }} style={{ flex: 1, height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPress={(e) => pick(touchX(e))} testID="hypnogram">
          {w > 0 && (
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={w} height={height}>
                <Defs>
                  {line && <LinearGradient id="hyFill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={line.color} stopOpacity={0.22} /><Stop offset="1" stopColor={line.color} stopOpacity={0} /></LinearGradient>}
                </Defs>
                {/* Grade: linhas da escala ligada; sem linha ligada, as divisões dos estágios */}
                {(line ? line.ticks.map((v) => Y(v)) : [0, 1, 2, 3, 4].map((i) => i * rowH)).map((y, i) => <Line key={i} x1={0} x2={w} y1={y} y2={y} stroke={colors.border} strokeWidth={1} />)}
                {/* Atividade: passos de cada hora, na faixa de baixo */}
                {actPts.map((p, i) => {
                  const x0 = Math.max(0, X(p.t)), x1 = Math.min(w, X(p.t + 3600e3)), bh = Math.max(2, (p.v / actMax) * (actH - 4));
                  return x1 - x0 > 1 ? <Rect key={`act${i}`} x={x0 + 1} y={height - bh} width={x1 - x0 - 2} height={bh} rx={3} fill={MC.move} opacity={0.75} /> : null;
                })}
                {/* Ligações entre um estágio e o seguinte (degraus) */}
                {segs.slice(1).map((s, i) => {
                  const p = segs[i];
                  if (p.s === s.s) return null;
                  const y1 = rowY(p.s) + barH / 2, y2 = rowY(s.s) + barH / 2;
                  return <Rect key={`l${i}`} x={X(s.a) - 0.5} y={Math.min(y1, y2)} width={1} height={Math.abs(y2 - y1)} fill={STAGE_COLOR[s.s]} opacity={sel ? 0.15 : 0.45} />;
                })}
                {segs.map((s, i) => (
                  <Rect key={i} x={X(s.a)} y={rowY(s.s)} width={Math.max(2, X(s.b) - X(s.a))} height={barH} rx={4} fill={STAGE_COLOR[s.s]} opacity={!sel || (sel.a === s.a && sel.s === s.s) ? 1 : 0.3} />
                ))}
                {shape.map((s, i) => s.dot ? <Circle key={`hr${i}`} cx={s.dot[0]} cy={s.dot[1]} r={2.5} fill={line!.color} /> : (
                  <SvgG key={`hr${i}`}><Path d={s.area!} fill="url(#hyFill)" /><Path d={s.line!} fill="none" stroke={line!.color} strokeWidth={2.2} strokeLinejoin="round" /></SvgG>
                ))}
                {stat && <Line x1={0} x2={w} y1={Y(stat.avg)} y2={Y(stat.avg)} stroke={colors.muted} strokeWidth={1.2} strokeDasharray="5 4" />}
                {sel && <Line x1={X((sel.a + sel.b) / 2)} x2={X((sel.a + sel.b) / 2)} y1={0} y2={height} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="3 3" />}
              </Svg>
              {stat && (
                <View style={{ position: 'absolute', left: 4, top: Math.max(0, Math.min(height - 18, Y(stat.avg) + 3)), backgroundColor: colors.surface, borderRadius: 4, paddingHorizontal: 4 }}>
                  <PlainText style={{ fontSize: 11, color: colors.muted }}>{tr('Average')} ({fmtNum(stat.avg, ov === 'o2' ? 1 : 0)} {line!.unit})</PlainText>
                </View>
              )}
            </View>
          )}
        </ZoomArea>
        {/* Escala da linha ligada, à direita, com a unidade no topo */}
        {line && (
          <View style={{ width: AX, height, paddingLeft: 6 }}>
            {line.ticks.map((v) => (
              <PlainText key={v} style={{ position: 'absolute', left: 6, top: Y(v) - 7, fontSize: 11, lineHeight: 14, color: colors.muted, fontVariant: ['tabular-nums'] }}>{v}</PlainText>
            ))}
          </View>
        )}
      </View>
      <View style={{ height: 14, marginTop: -4, marginRight: AX }}>
        {tickLabels.map(({ t, left }, i) => (
          <PlainText key={i} numberOfLines={1} maxFontSizeMultiplier={1} style={{ position: 'absolute', left, width: 34, textAlign: i === 0 ? 'left' : i === tickLabels.length - 1 ? 'right' : 'center', fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] }}>{clock(t)}</PlainText>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 16, rowGap: 4 }}>
        {(['awake', 'rem', 'light', 'deep'] as const).map((k) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: STAGE_COLOR[k] }} />
            <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{STAGE_LABEL[k]}</Text>
          </View>
        ))}
        {actPts.length > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: MC.move }} />
            <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>Activity</Text>
          </View>
        )}
      </View>
      {/* Mínima, média e máxima da linha ligada */}
      {stat && (
        <View testID="hypno-stats" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: colors.bg, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 6 }}>
          {([['arrow-down', 'Lowest', stat.min], ['pulse', 'Average', stat.avg], ['arrow-up', 'Highest', stat.max]] as const).map(([ic, l, v], i) => (
            <View key={l} style={{ flex: 1, alignItems: 'center', gap: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: colors.border }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name={ic} size={12} color={colors.muted} />
                <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{tr(l)}</Text>
              </View>
              <PlainText numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{fmtNum(v, ov === 'o2' ? 1 : 0)} {line!.unit}</PlainText>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** Barra horizontal empilhada (ex.: estágios do sono em %). */
export function StackBar({ parts, height = 12 }: { parts: { value: number; color: string }[]; height?: number }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <View style={{ flexDirection: 'row', height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: colors.border }}>
      {parts.map((p, i) => <View key={i} style={{ width: `${(p.value / total) * 100}%`, backgroundColor: p.color }} />)}
    </View>
  );
}

/** Linha de legenda/valor (cor, nome, valor à direita, barra de proporção opcional). */
export function LegendRow({ color, label, value, frac, range }: {
  color: string; label: string; value: string; frac?: number;
  /** Faixa típica [de, até] em fração 0..1 da mesma barra (desenhada como uma moldura clara por cima). */
  range?: [number, number];
}) {
  const c01 = (x: number) => Math.max(0, Math.min(1, x));
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.text }}>{label}</Text>
        <Text style={{ color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{value}</Text>
      </View>
      {frac != null && (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, marginLeft: 18, justifyContent: 'center' }}>
          <View style={{ width: `${c01(frac) * 100}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
          {range && (
            <View style={{ position: 'absolute', left: `${c01(range[0]) * 100}%`, width: `${Math.max(0.01, c01(range[1]) - c01(range[0])) * 100}%`, top: -3, bottom: -3, borderRadius: 4, borderWidth: 1.5, borderColor: colors.text, opacity: 0.55 }} />
          )}
        </View>
      )}
    </View>
  );
}

/** Área de um gráfico com pinça e arrasto. Os gestos ficam nesta camada de fora e o toque (onPress) no Pressable de dentro:
 * no mesmo Pressable, os manipuladores dele apagavam os da pinça (onResponderGrant/Move), e o gesto não ampliava nada.
 * Na web, touch-action: pan-y deixa a rolagem vertical com o navegador e manda a pinça e o arrasto lateral para o gráfico
 * (sem isso, a pinça ampliava a página inteira). */
export function ZoomArea({ handlers, style, onLayout, onPress, testID, children }: {
  handlers: object; style?: StyleProp<ViewStyle>; onLayout?: (e: LayoutChangeEvent) => void;
  onPress?: (e: GestureResponderEvent) => void; testID?: string; children?: ReactNode;
}) {
  return (
    <View {...handlers} ref={webPanY} style={style} onLayout={onLayout}>
      <Pressable onPress={onPress} testID={testID} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>{children}</Pressable>
    </View>
  );
}
/** Web: o navegador cuida só da rolagem vertical neste elemento; pinça e arrasto lateral vão para o JS. */
export const webPanY = (node: unknown) => {
  if (Platform.OS === 'web' && node && (node as { style?: CSSStyleDeclaration }).style) (node as { style: CSSStyleDeclaration }).style.touchAction = 'pan-y';
};

/** Gráfico de linha do dia (ex.: batimentos de hoje) com eixo de horas 0-24. */
export function DayLine({ points, color, height = 120, unit = '' }: { points: { t: number; v: number }[]; color: string; height?: number; unit?: string }) {
  return <DayChart points={points} color={color} height={height} unit={unit.trim()} stats={false} />;
}

/** Zoom de uma janela de tempo [a, b]: pinça com 2 dedos amplia em volta dos dedos, 1 dedo arrasta quando ampliado,
 * Ctrl + roda (ou pinça do trackpad) na web. `minLen` = menor janela (ms). Mesmo gesto do hipnograma do sono. */
export function useTimeZoom(a: number, b: number, w: number, minLen: number) {
  const [view, setView] = useState<[number, number] | null>(null);
  const viewRef = useRef<[number, number] | null>(null);
  viewRef.current = view;
  const g = useRef({ a, b, w, v0: [0, 0] as [number, number], d0: 0, mode: '' as '' | 'pinch' | 'pan' });
  g.current.a = a; g.current.b = b; g.current.w = w;
  const clamp = (lo: number, hi: number): [number, number] | null => {
    const G = g.current, full = G.b - G.a, len = Math.max(minLen, Math.min(full, hi - lo));
    if (len >= full - full * 1e-4) return null;
    const s0 = Math.max(G.a, Math.min(lo, G.b - len));
    return [s0, s0 + len];
  };
  const touches = (e: GestureResponderEvent) => e.nativeEvent.touches as unknown as { locationX: number; pageX: number }[];
  const pr = useRef(PanResponder.create({
    onStartShouldSetPanResponder: (e) => touches(e).length >= 2,
    onStartShouldSetPanResponderCapture: (e) => touches(e).length >= 2,
    onMoveShouldSetPanResponderCapture: (e) => touches(e).length >= 2,
    onMoveShouldSetPanResponder: (e, gs) => touches(e).length >= 2 || (viewRef.current != null && Math.abs(gs.dx) > 6 && Math.abs(gs.dx) > Math.abs(gs.dy)),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const G = g.current, t = touches(e);
      G.v0 = viewRef.current ?? [G.a, G.b];
      if (t.length >= 2) { G.mode = 'pinch'; G.d0 = Math.abs(t[0].pageX - t[1].pageX) || 1; } else G.mode = 'pan';
    },
    onPanResponderMove: (e, gs) => {
      const G = g.current, t = touches(e), [v0a, v0b] = G.v0, len0 = v0b - v0a;
      if (!G.w) return;
      if (t.length >= 2) {
        if (G.mode !== 'pinch') { G.mode = 'pinch'; G.d0 = Math.abs(t[0].pageX - t[1].pageX) || 1; G.v0 = viewRef.current ?? [G.a, G.b]; return; }
        const d = Math.abs(t[0].pageX - t[1].pageX) || 1, len = len0 * (G.d0 / d);
        const fx = Math.max(0, Math.min(1, (t[0].locationX + t[1].locationX) / 2 / G.w)), c = v0a + fx * len0;
        setView(clamp(c - fx * len, c - fx * len + len));
      } else if (G.mode === 'pan' && viewRef.current) {
        const dt = (-gs.dx / G.w) * len0;
        setView(clamp(v0a + dt, v0b + dt));
      }
    },
    onPanResponderRelease: () => { g.current.mode = ''; },
  })).current;
  const va = view?.[0] ?? a, vb = view?.[1] ?? b;
  const onWheel = (e: { ctrlKey?: boolean; deltaY: number; nativeEvent?: { offsetX?: number }; preventDefault?: () => void }) => {
    if (!e.ctrlKey || !w) return;
    e.preventDefault?.();
    const span = vb - va, fx = Math.max(0, Math.min(1, (e.nativeEvent?.offsetX ?? w / 2) / w)), len = span * (e.deltaY > 0 ? 1.15 : 0.87), c = va + fx * span;
    setView(clamp(c - fx * len, c - fx * len + len));
  };
  return { view, va, vb, reset: () => setView(null), handlers: { ...pr.panHandlers, ...(Platform.OS === 'web' ? { onWheel } : {}) } as object };
}

/** Chip "Ver tudo" que aparece com o gráfico ampliado (mesmo visual em todos os gráficos). */
export function ZoomReset({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} testID="zoom-reset" hitSlop={6} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name="contract-outline" size={14} color={colors.primary} />
      <PlainText style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>{text}</PlainText>
    </Pressable>
  );
}

/** Curva do dia inteiro (00:00 a 24:00), ex.: batimentos de hoje: eixo de valores à esquerda, área suave com degradê,
 * média tracejada com rótulo, toque mostra o valor e a hora, pinça amplia (como no Sono). Abaixo: menor, média e maior. */
/** Gráfico do dia: recomeça (zoom, toque) quando muda o dia ou a janela, senão ficava preso na janela do dia anterior. */
export function DayChart(props: Parameters<typeof DayChartBody>[0]) {
  const d0 = new Date(props.points[0]?.t ?? Date.now()); d0.setHours(0, 0, 0, 0);
  return <DayChartBody key={`${props.span?.[0] ?? d0.getTime()}-${props.span?.[1] ?? ''}`} {...props} />;
}

function DayChartBody({ points: all, color, height = 180, unit = '', span: dom, resetLabel = 'Show whole day', stats = true, domain, mark, statsOverride, gap = GAP.hr }: {
  points: { t: number; v: number }[]; color: string; height?: number; unit?: string;
  /** Buraco sem leitura que já quebra a linha (core/gaps; padrão: FC). */ gap?: number;
  /** Janela do eixo [início, fim] (padrão: o dia todo, 00 a 24 h). Ex.: a noite, deitar → acordar. */ span?: [number, number]; resetLabel?: string;
  /** false = sem a faixa Mais baixo / Média / Mais alto embaixo. */ stats?: boolean;
  /** Escala fixa [mín., máx.] (ex.: SpO2 85–100%). */ domain?: [number, number];
  /** Ponto em destaque (ex.: o mínimo da noite), com bolinha e hora. */ mark?: { t: number; v: number };
  /** Mín./média/máx. do dia vindos da origem (todos os batimentos), para bater com o widget; o que faltar sai da curva. */
  statsOverride?: { min?: number; avg?: number; max?: number };
}) {
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<{ t: number; v: number } | null>(null);
  // Só leituras que já aconteceram (Rod, 15/12: às 14h27 apareceu uma das 14h40), em ordem de hora
  const points = upToNow(all);
  const d0 = new Date(points[0]?.t ?? Date.now()); d0.setHours(0, 0, 0, 0);
  const a = dom?.[0] ?? d0.getTime(), b = dom?.[1] ?? a + 86400000;
  const z = useTimeZoom(a, b, w, 30 * 60e3);
  if (points.length < 2) return <Text style={{ color: colors.muted, textAlign: 'center', paddingVertical: 30 }}>No data yet</Text>;
  const vs = points.map((p) => p.v);
  const stat = { min: Math.min(...vs), avg: vs.reduce((x, y) => x + y, 0) / vs.length, max: Math.max(...vs) };
  // Escala: segue os valores (core/axis); fixa só quando a tela passa `domain`
  const auto = dayAxis(vs);
  const lo = domain ? domain[0] : auto.lo, hi = domain ? domain[1] : auto.hi;
  const dStep = domain ? (domain[1] - domain[0] > 20 ? 10 : 5) : auto.ticks[1] - auto.ticks[0];
  const yTicks: number[] = []; for (let v = lo; v <= hi; v += dStep) yTicks.push(v);
  const span = z.vb - z.va;
  const X = (t: number) => ((t - z.va) / span) * w;
  const Y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const vis = points.filter((p, i) => (p.t >= z.va && p.t <= z.vb) || (points[i + 1] && points[i + 1].t >= z.va && p.t < z.va) || (points[i - 1] && points[i - 1].t <= z.vb && p.t > z.vb));
  // Trecho por trecho (core/gaps): onde não houve leitura a linha quebra, nunca liga o antes ao depois
  const shape = w > 0 && vis.length > 1 ? nightShape(vis, gap, X, Y, height, smooth) : [];
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  const stepMin = [15, 30, 60, 120, 240].find((m) => w <= 0 || w / (span / (m * 60e3)) >= 52) ?? 240;
  const xTicks: number[] = [];
  { const t0 = new Date(z.va); t0.setMinutes(Math.ceil((t0.getHours() * 60 + t0.getMinutes()) / stepMin) * stepMin - t0.getHours() * 60, 0, 0); for (let t = t0.getTime(); t <= z.vb + 1; t += stepMin * 60e3) xTicks.push(t); }
  const onTap = (x: number) => {
    if (!w) return;
    const t = z.va + (Math.max(0, Math.min(w, x)) / w) * span;
    let best = points[0]; for (const p of points) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    setPick(pick && pick.t === best.t ? null : best);
  };
  const AX = 30;
  return (
    <View style={{ gap: 8 }}>
      {z.view && (
        <Pressable onPress={z.reset} testID="daychart-zoom-reset" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name="contract-outline" size={14} color={colors.primary} />
          <PlainText style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>{clock(z.va)} – {clock(z.vb)} · {tr(resetLabel)}</PlainText>
        </Pressable>
      )}
      {pick && (
        <PlainText testID="daychart-pick" style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{fmtNum(pick.v)} {unit} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {clock(pick.t)}</PlainText></PlainText>
      )}
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: AX, height }}>
          {yTicks.map((v) => <PlainText key={v} style={{ position: 'absolute', right: 6, top: Y(v) - 7, fontSize: 11, lineHeight: 14, color: colors.muted, fontVariant: ['tabular-nums'] }}>{v}</PlainText>)}
        </View>
        <ZoomArea handlers={z.handlers} style={{ flex: 1, height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPress={(e) => onTap(touchX(e))} testID="daychart">
          {w > 0 && (
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={w} height={height}>
                <Defs><LinearGradient id="dcFill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={color} stopOpacity={0.25} /><Stop offset="1" stopColor={color} stopOpacity={0} /></LinearGradient></Defs>
                {yTicks.map((v) => <Line key={v} x1={0} x2={w} y1={Y(v)} y2={Y(v)} stroke={colors.border} strokeWidth={1} />)}
                {xTicks.map((t) => <Line key={t} x1={X(t)} x2={X(t)} y1={0} y2={height} stroke={colors.border} strokeWidth={1} />)}
                {shape.map((r, i) => (r.area ? <Path key={`a${i}`} d={r.area} fill="url(#dcFill)" /> : null))}
                {shape.map((r, i) => (r.line ? <Path key={`l${i}`} d={r.line} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
                  : r.dot ? <Circle key={`d${i}`} cx={r.dot[0]} cy={r.dot[1]} r={2.5} fill={color} /> : null))}
                <Line x1={0} x2={w} y1={Y(stat.avg)} y2={Y(stat.avg)} stroke={color} strokeWidth={1.2} strokeDasharray="6 4" />
                {pick && <Line x1={X(pick.t)} x2={X(pick.t)} y1={0} y2={height} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="3 3" />}
                {mark && mark.t >= z.va && mark.t <= z.vb && <Circle cx={X(mark.t)} cy={Y(mark.v)} r={4.5} fill={colors.surface} stroke={color} strokeWidth={2.5} />}
              </Svg>
              {mark && mark.t >= z.va && mark.t <= z.vb && (
                <View testID="daychart-mark" style={{ position: 'absolute', left: Math.max(0, Math.min(w - 56, X(mark.t) - 28)), top: Math.min(height - 16, Y(mark.v) + 8), width: 56, alignItems: 'center' }}>
                  <PlainText style={{ fontSize: 11, fontWeight: '700', color }}>{clock(mark.t)}</PlainText>
                </View>
              )}
              <View style={{ position: 'absolute', right: 4, top: Math.max(0, Math.min(height - 18, Y(stat.avg) - 18)), backgroundColor: colors.surface, borderRadius: 4, paddingHorizontal: 4 }}>
                <PlainText style={{ fontSize: 11, color: colors.muted }}>{tr('Average')} {fmtNum(stat.avg)} {unit}</PlainText>
              </View>
            </View>
          )}
        </ZoomArea>
      </View>
      <View style={{ height: 14, marginLeft: AX }}>
        {w > 0 && axisLabels(xTicks, X, w, 36).map(({ t, left }) => (
          <PlainText key={t} numberOfLines={1} maxFontSizeMultiplier={1} style={{ position: 'absolute', left, width: 36, textAlign: 'center', fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] }}>{clock(t === b ? b - 60000 : t).replace('23:59', '24:00')}</PlainText>
        ))}
      </View>
      {stats && <MinAvgMax testID="daychart-stats" min={fmtNum(statsOverride?.min ?? stat.min)} avg={fmtNum(statsOverride?.avg ?? stat.avg)} max={fmtNum(statsOverride?.max ?? stat.max)} unit={unit} />}
    </View>
  );
}

/** Gráfico do período (um ponto por dia) das telas de métrica: eixo de valores à esquerda, faixa típica sombreada,
 * média tracejada com rótulo, dia sem dado = buraco (sem zero falso), toque mostra o valor e a data. */
export function PeriodChart({ data, color, height = 170, unit = '', band, dec = 0, connect = false, domain, lines, kind = 'line', ticks, label = 'Average', bandNote = 'your 14-day average', goal }: {
  /** Meta diária: linha tracejada (texto 50%) com legenda "Meta". */ goal?: number;
  data: { label: string; value?: number | null; color?: string }[]; color: string;
  /** 'bar' = uma barra por dia (cor própria em data[i].color, senão `color`), com o canto arredondado do kit. */ kind?: 'line' | 'bar';
  /** Linhas de grade fixas (ex.: limites dos estados do estresse 30, 60, 80). */ ticks?: number[]; height?: number; unit?: string; band?: [number, number]; dec?: number;
  /** Escala fixa [mín., máx.] em vez da automática. */ domain?: [number, number];
  /** Nome da linha principal na legenda (padrão: Média). */ label?: string;
  /** De onde vem a faixa típica (padrão: sua média dos 14 dias anteriores); null = faixa fixa, sem nota. */ bandNote?: string | null;
  /** Linhas extras no mesmo eixo (ex.: FC mínima e máxima por dia), com legenda; o toque mostra todas. */
  lines?: { label: string; color: string; values: (number | null | undefined)[] }[];
  /** true = liga os pontos mesmo com dias sem leitura no meio (métrica medida de vez em quando, como o VO₂ máx.). */ connect?: boolean;
}) {
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const n = data.length;
  const z = useTimeZoom(0, Math.max(1, n - 1), w, Math.min(Math.max(1, n - 1), 6)); // pinça até 7 dias na tela
  const vs = data.map((d) => d.value).filter((v): v is number => v != null && isFinite(v));
  if (!vs.length) return <Text style={{ color: colors.muted, textAlign: 'center', paddingVertical: 30 }}>No data yet</Text>;
  const avg = vs.reduce((x, y) => x + y, 0) / vs.length;
  const ex = (lines ?? []).flatMap((l) => l.values).filter((v): v is number => v != null && isFinite(v));
  const mn = Math.min(...vs, ...ex, band?.[0] ?? Infinity), mx = Math.max(...vs, ...ex, band?.[1] ?? -Infinity, goal ?? -Infinity);
  const fv = (v: number) => `${fmtNum(v, dec)}${unit ? ` ${unit}` : ''}`;
  // Passo "redondo" (core/axis); escala fixa quando a métrica pede
  const sc = niceScale(mn, mx, { bar: kind === 'bar' });
  // escala fixa nunca corta leitura abaixo do piso (SpO2 80% com piso 85)
  const lo = domain ? (mn < domain[0] ? Math.floor((mn - 2) / 5) * 5 : domain[0]) : sc.lo, hi = domain ? domain[1] : sc.hi;
  const step = domain ? (domain[1] - lo) / 4 : sc.step;
  const yTicks: number[] = []; if (ticks) yTicks.push(lo, ...ticks.filter((t) => t > lo && t < hi), hi); else if (domain) for (let v = lo; v <= hi + 1e-9; v += step) yTicks.push(+v.toFixed(3)); else yTicks.push(...sc.ticks);
  // Em barras cada dia ocupa uma vaga inteira (meio vão de folga nas pontas)
  const X = (i: number) => (kind === 'bar' ? ((i + 0.5 - z.va) / Math.max(1e-6, z.vb - z.va + 1)) * w : n <= 1 ? w / 2 : ((i - z.va) / Math.max(1e-6, z.vb - z.va)) * w);
  const bw = kind === 'bar' ? (w / Math.max(1, z.vb - z.va + 1)) * 0.64 : 0;
  const Y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  // Trechos contínuos (um dia sem dado quebra a linha)
  const runs: [number, number][][] = []; let cur: [number, number][] = [];
  data.forEach((d, i) => { if (d.value != null && isFinite(d.value)) cur.push([X(i), Y(d.value)]); else if (cur.length && !connect) { runs.push(cur); cur = []; } });
  if (cur.length) runs.push(cur);
  // Um ponto por dia: linha reta entre os dias (a curva suave inventava picos entre eles)
  const seg = (r: [number, number][]) => r.map(([x, y], k) => `${k ? 'L' : 'M'}${x},${y}`).join(' ');
  const onTap = (x: number) => {
    if (!w) return;
    let i = Math.max(0, Math.min(n - 1, Math.round(z.va + (Math.max(0, Math.min(w, x)) / w) * (z.vb - z.va))));
    for (let k = 0; k < n && data[i]?.value == null; k++) { if (data[i - k]?.value != null) { i = i - k; break; } if (data[i + k]?.value != null) { i = i + k; break; } }
    setPick(pick === i ? null : i);
  };
  const p = pick != null ? data[pick] : null;
  const AX = 30;
  const f0 = Math.max(0, Math.ceil(z.va - 1e-6)), f1 = Math.min(n - 1, Math.floor(z.vb + 1e-6));
  const labelIdx = n > 1 ? [f0, Math.round((f0 + f1) / 2), f1] : [0];
  return (
    <View style={{ gap: 8 }}>
      {z.view && <ZoomReset text={`${data[f0]?.label} – ${data[f1]?.label} · ${tr('Show all')}`} onPress={z.reset} />}
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: AX, height }}>
          {yTicks.map((v) => <PlainText key={v} style={{ position: 'absolute', right: 6, top: Y(v) - 7, fontSize: 11, lineHeight: 14, color: colors.muted, fontVariant: ['tabular-nums'] }}>{fmtNum(v, step < 1 ? 1 : 0)}</PlainText>)}
        </View>
        <ZoomArea handlers={z.handlers} style={{ flex: 1, height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPress={(e) => onTap(touchX(e))} testID="period-chart">
          {w > 0 && (
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={w} height={height}>
                <Defs><LinearGradient id="pcFill" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={color} stopOpacity={0.2} /><Stop offset="1" stopColor={color} stopOpacity={0} /></LinearGradient></Defs>
                {yTicks.map((v) => <Line key={v} x1={0} x2={w} y1={Y(v)} y2={Y(v)} stroke={colors.border} strokeWidth={1} />)}
                {band && <Rect x={0} y={Y(band[1])} width={w} height={Math.max(1, Y(band[0]) - Y(band[1]))} fill={color} opacity={0.1} />}
                {kind === 'bar' && data.map((d, i) => { if (d.value == null || !isFinite(d.value) || d.value <= 0) return null; const top = Y(d.value), r = Math.min(4, bw / 2); return <Rect key={`b${i}`} x={X(i) - bw / 2} y={top} width={bw} height={Math.max(2, height - top)} rx={r} fill={d.color ?? color} opacity={pick == null || pick === i ? 1 : 0.35} />; })}
                {kind === 'line' && runs.map((r, i) => (r.length > 1
                  ? <Fragment key={i}>{!lines?.length && <Path d={`${seg(r)} L${r[r.length - 1][0]},${height} L${r[0][0]},${height} Z`} fill="url(#pcFill)" />}<Path d={seg(r)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />{(f1 - f0 <= 31 || connect) && r.map(([x, y], k) => <Circle key={k} cx={x} cy={y} r={2.2} fill={color} />)}</Fragment>
                  : <Circle key={i} cx={r[0][0]} cy={r[0][1]} r={3} fill={color} />))}
                {lines?.map((l, li) => { const pts = l.values.map((v, i) => (v != null && isFinite(v) ? [X(i), Y(v)] as [number, number] : null)).filter((q): q is [number, number] => q != null); return <Fragment key={`l${li}`}><Path d={seg(pts)} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" />{f1 - f0 <= 31 && pts.map(([x, y], k) => <Circle key={k} cx={x} cy={y} r={2.2} fill={l.color} />)}{pick != null && l.values[pick] != null && <Circle cx={X(pick)} cy={Y(l.values[pick]!)} r={4.5} fill={l.color} stroke={colors.surface} strokeWidth={2} />}</Fragment>; })}
                {!lines?.length && kind === 'line' && <Line x1={0} x2={w} y1={Y(avg)} y2={Y(avg)} stroke={color} strokeWidth={1.2} strokeDasharray="6 4" />}
                {goal != null && goal > 0 && <Line x1={0} x2={w} y1={Y(goal)} y2={Y(goal)} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1.2} strokeDasharray="4 4" />}
                {p?.value != null && kind === 'line' && <><Line x1={X(pick!)} x2={X(pick!)} y1={0} y2={height} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="3 3" /><Circle cx={X(pick!)} cy={Y(p.value)} r={4.5} fill={color} stroke={colors.surface} strokeWidth={2} /></>}
              </Svg>
            </View>
          )}
          {w > 0 && p?.value != null && (() => {
            // Balão logo acima do dia tocado (Rod, 2026-12-09): data + valor(es), cada um com a sua cor
            const rows = lines?.length
              ? [lines[0], { label: '', color, values: data.map((d) => d.value) }, ...lines.slice(1)].filter((l) => l.values[pick!] != null).map((l) => ({ c: l.color, v: l.values[pick!]! }))
              : [{ c: p.color ?? color, v: p.value }];
            const topV = Math.max(...rows.map((r) => r.v)), BW = 112, BH = 22 + rows.length * 18;
            const left = Math.max(0, Math.min(w - BW, X(pick!) - BW / 2)), top = Math.max(0, Y(topV) - BH - 8);
            return (
              <View testID="period-pick" style={{ position: 'absolute', left, top, width: BW, pointerEvents: 'none', backgroundColor: colors.bg, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingVertical: 5, paddingHorizontal: 8, gap: 2 }}>
                <PlainText numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>{p.label}</PlainText>
                {rows.map((r, k) => (
                  <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: r.c }} />
                    <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{fv(r.v)}</PlainText>
                  </View>
                ))}
              </View>
            );
          })()}
        </ZoomArea>
      </View>
      <View style={{ height: 14, marginLeft: AX }}>
        {w > 0 && labelIdx.map((i, k) => (
          <PlainText key={i} style={{ position: 'absolute', left: Math.max(0, Math.min(w - 60, X(i) - 30)), width: 60, textAlign: k === 0 ? 'left' : k === labelIdx.length - 1 ? 'right' : 'center', fontSize: 11, color: colors.muted }}>{data[i].label}</PlainText>
        ))}
      </View>
      {!!lines?.length && (
        <View testID="period-legend" style={{ flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
          {[lines[0], { label, color }, ...lines.slice(1)].map((l) => (
            <View key={l.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.color }} />
              <Text style={{ fontSize: 12, color: colors.text }}>{l.label}</Text>
            </View>
          ))}
        </View>
      )}
      {goal != null && goal > 0 && (
        <View testID="period-goal" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 14, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: colors.text, opacity: 0.5 }} />
          <PlainText style={{ fontSize: 11, color: colors.muted }}>{tr('Goal')} {fv(goal)}</PlainText>
        </View>
      )}
      {band && !lines?.length && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 12, height: 8, borderRadius: 2, backgroundColor: color, opacity: 0.25 }} />
          <PlainText style={{ fontSize: 11, color: colors.muted }}>{tr('Typical range')} {fmtNum(band[0], Number.isInteger(band[0]) ? 0 : 1)}–{fmtNum(band[1], Number.isInteger(band[1]) ? 0 : 1)} {unit}{bandNote ? ` · ${tr(bandNote)}` : ''}</PlainText>
          <View style={{ width: 14, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: color, marginLeft: 6 }} />
          <Text style={{ fontSize: 11, color: colors.muted }}>Average</Text>
        </View>
      )}
    </View>
  );
}

/** Aviso de dados de exemplo / sem conexão (topo das telas de saúde). */
export function HealthNotice({ isSample, onPress }: { isSample: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: isSample ? colors.warnSoft : colors.primarySoft }}>
      <Ionicons name={isSample ? 'flask-outline' : 'watch-outline'} size={20} color={isSample ? colors.warn : colors.primary} />
      <Text style={{ flex: 1, color: colors.text, fontSize: 13 }}>{isSample ? 'Sample data. Connect your device to see your own numbers.' : 'Connect your device to see your numbers.'}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  );
}

/** Dias da semana da Saúde: IDÊNTICO à faixa da H2 (`WeekStrip`, a oficial): mesmas medidas e cores. Dia com a meta de passos batida
 * = anel azul inteiro e número azul; senão anel fino claro. Sigla de hoje em azul; escolhido = fundo azul claro; futuros apagados.
 * `onPress(i)` escolhe o dia. */
export function WeekRings({ days, selected, onPress, cellWidth = 44 }: {
  days: { label: string; day?: number; rings: { value: number; color: string }[]; today?: boolean; future?: boolean }[]; selected?: number; onPress?: (i: number) => void; size?: number; cellWidth?: number;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {days.map((d, i) => {
        const on = selected === i, today = !!d.today, future = !!d.future;
        const done = (d.rings[d.rings.length - 1]?.value ?? 0) >= 1;
        return (
          <Pressable key={i} onPress={onPress ? () => onPress(i) : undefined} disabled={!onPress || future}
            style={{ width: cellWidth, alignItems: 'center', gap: 6, paddingVertical: 9, borderRadius: 18, backgroundColor: on ? colors.primarySoft : 'transparent', opacity: future ? 0.45 : 1 }}>
            {/* PlainText: a sigla já vem no idioma do app (o dicionário trocaria "Sex" por "Sexo") */}
            <PlainText style={{ fontSize: 12, lineHeight: 14, fontWeight: on || today ? '800' : '600', color: today ? colors.primary : colors.muted }}>{d.label}</PlainText>
            <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              {!future && (
                <Svg width={36} height={36} style={{ position: 'absolute' }}>
                  <Circle cx={18} cy={18} r={15.5} fill="none" stroke={done ? colors.primary : colors.border} strokeWidth={done ? 2.6 : 1.6} />
                </Svg>
              )}
              {d.day != null && <Text style={{ fontSize: 15, lineHeight: 18, fontWeight: on || today ? '800' : '600', color: done ? colors.primary : colors.text }}>{d.day}</Text>}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Passos acumulados ao longo do dia (0–24 h) com a linha da meta e o ponto em que ela foi batida.
 * `byHour` = passos em cada hora; `untilHour` corta a linha na hora atual (hoje).
 */
export function CumulativeLine({ byHour, goal, color, untilHour = 23, height = 120 }: { byHour: number[]; goal?: number; color: string; untilHour?: number; height?: number }) {
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const z = useTimeZoom(0, 24, w, 1); // pinça até 1 hora na tela
  const cum: number[] = [];
  byHour.slice(0, untilHour + 1).forEach((v, i) => cum.push((cum[i - 1] ?? 0) + (v || 0)));
  const total = cum[cum.length - 1] ?? 0;
  if (!total) return <Text style={{ color: colors.muted, textAlign: 'center', paddingVertical: 30 }}>No data yet</Text>;
  const hi = Math.max(total, goal ?? 0) * 1.1;
  const x = (h: number) => ((h - z.va) / Math.max(1e-6, z.vb - z.va)) * w;
  const y = (v: number) => height - (v / hi) * height;
  const pts = [`${x(0)},${y(0)}`, ...cum.map((v, i) => `${x(i + 1)},${y(v)}`)].join(' ');
  const hitIdx = goal ? cum.findIndex((v) => v >= goal) : -1;
  const span = z.vb - z.va, stepH = [1, 2, 3, 6].find((s) => w <= 0 || w / (span / s) >= 48) ?? 6;
  const ticks: number[] = []; for (let h = Math.ceil(z.va / stepH) * stepH; h <= z.vb + 1e-6; h += stepH) ticks.push(h);
  const hh = (h: number) => `${String(Math.round(h)).padStart(2, '0')}h`;
  return (
    <View style={{ gap: 6 }}>
      {z.view && <ZoomReset text={`${hh(z.va)} – ${hh(z.vb)} · ${tr('Show whole day')}`} onPress={z.reset} />}
      {pick != null && <PlainText testID="cumline-pick" style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{fmtNum(cum[pick])} <PlainText style={{ fontWeight: '400', color: colors.muted }}>· {tr('until')} {hh(pick + 1)}</PlainText></PlainText>}
      <ZoomArea handlers={z.handlers} style={{ height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onPress={(e) => { if (!w) return; const i = Math.max(0, Math.min(cum.length - 1, Math.round(z.va + (touchX(e) / w) * span) - 1)); setPick(pick === i ? null : i); }} testID="cumline">
        {w > 0 && (
          <View style={{ pointerEvents: 'none' }}>
            <Svg width={w} height={height}>
              {ticks.map((h) => <Line key={h} x1={x(h)} x2={x(h)} y1={0} y2={height} stroke={colors.border} strokeWidth={1} />)}
              {goal != null && <Line x1={0} x2={w} y1={y(goal)} y2={y(goal)} stroke={colors.text} strokeOpacity={0.5} strokeWidth={1.5} strokeDasharray="5 5" />}
              <Polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {hitIdx >= 0 && <Circle cx={x(hitIdx + 1)} cy={y(cum[hitIdx])} r={5} fill={colors.success} stroke={colors.bg} strokeWidth={2} />}
              {pick != null && <Circle cx={x(pick + 1)} cy={y(cum[pick])} r={4.5} fill={color} stroke={colors.surface} strokeWidth={2} />}
            </Svg>
          </View>
        )}
      </ZoomArea>
      <View style={{ height: 14 }}>
        {w > 0 && axisLabels(ticks, x, w, 30).map(({ t: h, left }) => (
          <PlainText key={h} numberOfLines={1} maxFontSizeMultiplier={1} style={{ position: 'absolute', left, width: 30, textAlign: 'center', fontSize: 11, color: colors.muted }}>{hh(h)}</PlainText>
        ))}
      </View>
    </View>
  );
}

/** "N de M dentro da sua faixa" com um selo por métrica (verde dentro, amarelo fora). */
export function InRangeChips({ items }: { items: { label: string; ok: boolean }[] }) {
  if (!items.length) return null;
  const ok = items.filter((i) => i.ok).length;
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 13, color: colors.muted }}>{ok}/{items.length} {tr('metrics within your range')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {items.map((i) => (
          <View key={i.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: i.ok ? colors.successSoft : colors.warnSoft }}>
            <Ionicons name={i.ok ? 'checkmark-circle' : 'alert-circle'} size={14} color={i.ok ? colors.success : colors.warn} />
            <Text style={{ fontSize: 12, color: colors.text }}>{i.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Sinais vitais com a faixa típica (opção A do Vitals Lab, 2026-12-04): cada linha mostra o valor de hoje, a faixa da sua média de 14 dias
 * (sombreada) e um ponto onde você está; verde dentro da faixa, âmbar fora. A escala vai de meia faixa abaixo a meia faixa acima. */
export type VitalRow = { /** Métrica da tela de detalhe (abre ao tocar na linha). */ id?: string; label: string; value: string; unit?: string; cur: number; lo: number; hi: number; ok: boolean; loTxt: string; hiTxt: string; diffTxt?: string };
export function VitalRanges({ items, onPick }: { items: VitalRow[]; onPick?: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <View style={{ gap: 14 }}>
      {items.map((i) => {
        const half = Math.max((i.hi - i.lo) / 2, 1e-6), min = i.lo - half, span = (i.hi + half) - min;
        const at = (v: number) => Math.max(0, Math.min(1, (v - min) / span)) * 100;
        const col = i.ok ? colors.success : colors.warn;
        return (
          <Pressable key={i.label} disabled={!onPick || !i.id} onPress={() => i.id && onPick?.(i.id)} testID={i.id ? `vital-${i.id}` : undefined} style={{ gap: 7 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted }}>{i.label}</Text>
              <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>{i.value}</Text>
              {!!i.unit && <Text style={{ fontSize: 12, color: colors.muted }}>{i.unit}</Text>}
              {!!onPick && !!i.id && <Ionicons name="chevron-forward" size={13} color={colors.faint} />}
            </View>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.border, justifyContent: 'center' }}>
              <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${at(i.lo)}%`, width: `${at(i.hi) - at(i.lo)}%`, borderRadius: 4, backgroundColor: colors.successSoft }} />
              <View style={{ position: 'absolute', left: `${at(i.cur)}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: col, borderWidth: 3, borderColor: colors.surface }} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 11, color: colors.muted }}>{tr('typical')} {i.loTxt}–{i.hiTxt}</Text>
              {!!i.diffTxt && <Text style={{ fontSize: 11, color: i.ok ? colors.muted : colors.warn }}>{i.diffTxt}</Text>}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function NavArrow({ icon, onPress, testID }: { icon: IconName; onPress?: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={10} testID={testID}
      style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, opacity: onPress ? 1 : 0.35 }}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

/** Seletor de dia/noite das telas da Saúde (o mesmo do Sono): ‹ data · legenda › . Sem onPrev/onNext a seta fica apagada. */
export function DayBar({ date, sub, onPrev, onNext, testID = 'day' }: { date: string; sub?: string; onPrev?: () => void; onNext?: () => void; testID?: string }) {
  const label = new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} testID={`${testID}-bar`}>
      <NavArrow icon="chevron-back" testID={`${testID}-prev`} onPress={onPrev} />
      <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
        <PlainText numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{label}</PlainText>
        <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted, minHeight: 16 }}>{sub ?? ''}</Text>
      </View>
      <NavArrow icon="chevron-forward" testID={`${testID}-next`} onPress={onNext} />
    </View>
  );
}

/**
 * Medições soltas de um dia (00 a 24 h), ex.: pressão arterial: cada medição é uma haste do valor baixo ao alto,
 * com um ponto em cada ponta na sua cor. Mesmo eixo, grade, pinça e balão dos outros gráficos do kit.
 */
export function DayReadings({ day, readings, hiColor, loColor, unit = '', height = 170, ticks }: {
  day: string; readings: { t: number; hi: number; lo: number; color?: string }[]; hiColor: string; loColor: string; unit?: string; height?: number;
  /** Linhas de grade fixas (ex.: 80, 120, 140 na pressão). */ ticks?: number[];
}) {
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const a = new Date(`${day}T00:00:00`).getTime(), b = a + 86400000;
  const z = useTimeZoom(a, b, w, 60 * 60e3);
  if (!readings.length) return <Text style={{ color: colors.muted, textAlign: 'center', paddingVertical: 30 }}>No readings this day</Text>;
  const mn = Math.min(...readings.map((r) => r.lo), ...(ticks ?? [])), mx = Math.max(...readings.map((r) => r.hi), ...(ticks ?? []));
  const step = mx - mn > 60 ? 20 : 10;
  const lo = Math.floor((mn - 5) / step) * step, hi = Math.ceil((mx + 5) / step) * step;
  const yTicks: number[] = []; for (let v = lo; v <= hi; v += step) yTicks.push(v);
  const span = z.vb - z.va;
  const X = (t: number) => ((t - z.va) / span) * w;
  const Y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const clock = (ms: number) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  const stepMin = [60, 120, 180, 240, 360].find((m) => w <= 0 || w / (span / (m * 60e3)) >= 52) ?? 360;
  const xTicks: number[] = []; for (let t = Math.ceil((z.va - a) / (stepMin * 60e3)) * stepMin * 60e3 + a; t <= z.vb + 1; t += stepMin * 60e3) xTicks.push(t);
  const onTap = (x: number) => {
    if (!w) return;
    const t = z.va + (x / w) * span;
    let best = 0; readings.forEach((r, i) => { if (Math.abs(r.t - t) < Math.abs(readings[best].t - t)) best = i; });
    setPick(pick === best ? null : best);
  };
  const AX = 30, p = pick != null ? readings[pick] : null;
  return (
    <View style={{ gap: 8 }}>
      {z.view && <ZoomReset text={`${clock(z.va)} – ${clock(z.vb)} · ${tr('Show whole day')}`} onPress={z.reset} />}
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: AX, height }}>
          {yTicks.map((v) => <PlainText key={v} style={{ position: 'absolute', right: 6, top: Y(v) - 7, fontSize: 11, lineHeight: 14, color: colors.muted, fontVariant: ['tabular-nums'] }}>{v}</PlainText>)}
        </View>
        <ZoomArea handlers={z.handlers} style={{ flex: 1, height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} onPress={(e) => onTap(touchX(e))} testID="day-readings">
          {w > 0 && (
            <View style={{ pointerEvents: 'none' }}>
              <Svg width={w} height={height}>
                {yTicks.map((v) => <Line key={v} x1={0} x2={w} y1={Y(v)} y2={Y(v)} stroke={colors.border} strokeWidth={1} />)}
                {xTicks.map((t) => <Line key={t} x1={X(t)} x2={X(t)} y1={0} y2={height} stroke={colors.border} strokeWidth={1} />)}
                {ticks?.map((v) => <Line key={`k${v}`} x1={0} x2={w} y1={Y(v)} y2={Y(v)} stroke={colors.text} strokeOpacity={0.35} strokeWidth={1} strokeDasharray="5 5" />)}
                {readings.map((r, i) => {
                  const x = X(r.t), op = pick == null || pick === i ? 1 : 0.35;
                  return (
                    <Fragment key={i}>
                      <Rect x={x - 3} y={Y(r.hi)} width={6} height={Math.max(2, Y(r.lo) - Y(r.hi))} rx={3} fill={r.color ?? colors.border} opacity={0.35 * op} />
                      <Circle cx={x} cy={Y(r.hi)} r={pick === i ? 5.5 : 4.5} fill={hiColor} stroke={colors.surface} strokeWidth={1.5} opacity={op} />
                      <Circle cx={x} cy={Y(r.lo)} r={pick === i ? 5.5 : 4.5} fill={loColor} stroke={colors.surface} strokeWidth={1.5} opacity={op} />
                    </Fragment>
                  );
                })}
              </Svg>
            </View>
          )}
          {w > 0 && p && (() => {
            const BW = 112, left = Math.max(0, Math.min(w - BW, X(p.t) - BW / 2)), top = Math.max(0, Y(p.hi) - 70);
            return (
              <View testID="day-readings-pick" style={{ position: 'absolute', left, top, width: BW, pointerEvents: 'none', backgroundColor: colors.bg, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingVertical: 5, paddingHorizontal: 8, gap: 2 }}>
                <PlainText style={{ fontSize: 11, color: colors.muted }}>{clock(p.t)}</PlainText>
                {[[hiColor, p.hi], [loColor, p.lo]].map(([c, v]) => (
                  <View key={String(c)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: c as string }} />
                    <PlainText style={{ fontSize: 13, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }}>{fmtNum(v as number)}{unit ? ` ${unit}` : ''}</PlainText>
                  </View>
                ))}
              </View>
            );
          })()}
        </ZoomArea>
      </View>
      <View style={{ height: 14, marginLeft: AX }}>
        {w > 0 && axisLabels(xTicks, X, w, 36).map(({ t, left }) => (
          <PlainText key={t} numberOfLines={1} maxFontSizeMultiplier={1} style={{ position: 'absolute', left, width: 36, textAlign: 'center', fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] }}>{t >= b ? '24:00' : clock(t)}</PlainText>
        ))}
      </View>
    </View>
  );
}

/** Um dia da faixa de dias da Saúde, igual à do Hoje do ProteinWay (Rod, 11/12/2026): o dia escolhido num cartão, anel neutro que
 * enche com a % da meta de passos (`frac`, null = sem passos), hoje com o dia da semana em destaque e futuros apagados. */
export function StripDay({ date, cw, frac, selected, today, past, onPress, testID }: { date: Date; cw: number; frac: number | null; selected: boolean; today: boolean; past: boolean; onPress?: () => void; testID?: string }) {
  const future = !onPress;
  const w = frac != null ? Math.min(100, Math.floor(frac * 100 + 1e-9)) : 0;
  return (
    <Pressable disabled={future} onPress={onPress} testID={testID} accessibilityRole="button" accessibilityState={{ selected }}
      accessibilityLabel={`${weekdayShort(date)} ${date.getDate()}${future ? '' : frac != null ? ` · ${w}%` : ''}`}
      style={{ width: cw, alignItems: 'center', gap: 7, paddingVertical: 9, borderRadius: 18, backgroundColor: selected ? colors.surface : 'transparent', borderWidth: 1, borderColor: selected ? colors.border : 'transparent', opacity: future && !selected ? 0.45 : 1 }}>
      <PlainText style={{ fontSize: 12, fontWeight: selected || today ? '800' : '600', color: today ? colors.primary : colors.muted }}>{weekdayShort(date)}</PlainText>
      <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
        {!future && (
          <Svg width={36} height={36} viewBox="0 0 36 36" style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={18} cy={18} r={15.5} fill="none" stroke={colors.border} strokeWidth={frac != null ? 2.4 : 1.6} />
            {frac != null && <Circle cx={18} cy={18} r={15.5} fill="none" stroke={past ? colors.muted : colors.text} strokeWidth={2.4} strokeLinecap="round" strokeDasharray={`${(Math.min(1, w / 100) * 97.4).toFixed(1)} 97.4`} />}
          </Svg>
        )}
        <PlainText style={{ fontSize: 15, fontWeight: selected || today ? '800' : '600', color: colors.text }}>{date.getDate()}</PlainText>
      </View>
    </Pressable>
  );
}
