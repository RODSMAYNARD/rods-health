/**
 * Gráfico do dia (00–24 h) com toque: um dedo desliza e mostra a hora e o valor daquele ponto; dois dedos em pinça
 * aproximam ou afastam (e arrastam a janela). Na web: passar o mouse mostra o valor, pinça do trackpad (ctrl + roda) dá zoom
 * e a roda na horizontal anda pela janela. "Ver o dia todo" volta ao 00–24 h.
 * Linha (ex.: batimentos a cada 5 min, com buracos onde não houve leitura) ou barras por hora (ex.: passos).
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';
import { colors, PlainText, Text, tr } from './host';

type Pt = { t: number; v: number };
type Win = { a: number; b: number }; // janela visível, em horas desde 00:00 (0–24)

const pad = (n: number) => String(n).padStart(2, '0');
/** 13.5 -> "13:30" */
export const hhmm = (h: number) => { const m = Math.round(h * 60); return `${pad(Math.floor(m / 60) % 25)}:${pad(m % 60)}`; };
const TICK_STEPS = [15, 30, 60, 120, 180, 360]; // minutos
const GAP_MS = 20 * 60000; // sem leitura por mais que isso = buraco na linha

export function DayChart({ kind, day, points, hours, color, unit, fmt = (v) => String(Math.round(v)), refLine, height = 140, minSpan, testID }: {
  kind: 'line' | 'bars';
  /** Dia do gráfico (AAAA-MM-DD): 00:00 desse dia é o início do eixo. */
  day: string;
  /** Linha: pontos com hora (ms) e valor. */ points?: Pt[];
  /** Barras: 24 valores, um por hora (null = sem dado). */ hours?: (number | null | undefined)[];
  color: string;
  /** Unidade mostrada junto ao valor (ex.: "bpm", "steps"; traduzida). */ unit: string;
  fmt?: (v: number) => string;
  /** Linha de referência tracejada (ex.: FC de repouso). */ refLine?: { v: number; label: string };
  height?: number;
  /** Menor janela de zoom, em horas (padrão: 1 h na linha, 3 h nas barras). */ minSpan?: number;
  testID?: string;
}) {
  const d0 = useMemo(() => new Date(`${day}T00:00:00`).getTime(), [day]);
  const [w, setW] = useState(0);
  const [win, setWin] = useState<Win>({ a: 0, b: 24 });
  const [sel, setSel] = useState<number | null>(null);
  const span = win.b - win.a;
  const zoomed = span < 23.99;
  const MIN = minSpan ?? (kind === 'bars' ? 3 : 1);

  // Volta ao dia inteiro quando o dia muda
  useEffect(() => { setWin({ a: 0, b: 24 }); setSel(null); }, [day]);

  const pts = useMemo(() => (points ?? []).map((p) => ({ h: (p.t - d0) / 3600000, v: p.v, t: p.t })).filter((p) => p.h >= 0 && p.h <= 24), [points, d0]);
  const bars = hours ?? [];

  // ---------- escala ----------
  const xOf = (h: number) => ((h - win.a) / span) * w;
  const hOf = (x: number) => win.a + (Math.max(0, Math.min(w, x)) / Math.max(1, w)) * span;
  const vis = kind === 'line' ? pts.filter((p) => p.h >= win.a - 0.1 && p.h <= win.b + 0.1) : [];
  const visBars = kind === 'bars' ? bars.map((v, i) => ({ i, v: v ?? null })).filter((x) => x.i + 1 > win.a && x.i < win.b) : [];
  let lo = 0, hi = 1;
  if (kind === 'line' && vis.length) {
    const vs = vis.map((p) => p.v).concat(refLine && !zoomed ? [refLine.v] : []);
    lo = Math.min(...vs) - 4; hi = Math.max(...vs) + 4;
  } else if (kind === 'bars') {
    hi = Math.max(1, ...visBars.map((x) => x.v ?? 0)) * 1.12;
  }
  const yOf = (v: number) => height - ((v - lo) / Math.max(1e-6, hi - lo)) * height;

  // ---------- valor no ponto tocado ----------
  const at = (h: number): { label: string; v: number | null } => {
    if (kind === 'bars') {
      const i = Math.max(0, Math.min(23, Math.floor(h)));
      return { label: `${hhmm(i)}–${hhmm(i + 1)}`, v: bars[i] ?? null };
    }
    let best: (typeof pts)[number] | null = null;
    for (const p of pts) if (!best || Math.abs(p.h - h) < Math.abs(best.h - h)) best = p;
    if (!best || Math.abs(best.h - h) * 3600000 > 10 * 60000) return { label: hhmm(h), v: null };
    return { label: hhmm(best.h), v: best.v };
  };
  const selInfo = sel != null ? at(sel) : null;
  const selH = sel != null ? (kind === 'bars' ? Math.floor(sel) + 0.5 : selInfo?.v != null ? pts.reduce((b, p) => (Math.abs(p.h - sel) < Math.abs(b - sel) ? p.h : b), sel) : sel) : null;

  // ---------- gestos ----------
  const g = useRef({ mode: 'none' as 'none' | 'scrub' | 'pinch', d0: 0, c0: 0, win0: { a: 0, b: 24 }, sx: 0, sy: 0, moved: false });
  const live = useRef({ win, w, MIN });
  live.current = { win, w, MIN };
  const clampWin = (a: number, s: number): Win => { const sp = Math.max(live.current.MIN, Math.min(24, s)); const a2 = Math.max(0, Math.min(24 - sp, a)); return { a: a2, b: a2 + sp }; };
  const hAt = (x: number, wn = live.current.win) => wn.a + (Math.max(0, Math.min(live.current.w, x)) / Math.max(1, live.current.w)) * (wn.b - wn.a);
  const touchesOf = (e: GestureResponderEvent) => (e.nativeEvent.touches ?? []) as unknown as { locationX: number; pageX: number }[];
  const startPinch = (e: GestureResponderEvent) => {
    const t = touchesOf(e);
    g.current.mode = 'pinch';
    g.current.d0 = Math.max(10, Math.abs(t[0].pageX - t[1].pageX));
    const cx = (t[0].locationX + t[1].locationX) / 2;
    g.current.c0 = hAt(cx);
    g.current.win0 = live.current.win;
    setSel(null);
  };
  const pr = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // A rolagem da tela só leva o toque se o dedo estiver indo para cima/baixo (não durante pinça ou ao deslizar no gráfico)
    onPanResponderTerminationRequest: () => g.current.mode === 'none' || (g.current.mode === 'scrub' && !g.current.moved),
    onPanResponderGrant: (e) => {
      const t = touchesOf(e);
      if (t.length >= 2) return startPinch(e);
      g.current.mode = 'scrub'; g.current.moved = false;
      g.current.sx = e.nativeEvent.locationX; g.current.sy = e.nativeEvent.pageY;
      setSel(hAt(e.nativeEvent.locationX));
    },
    onPanResponderMove: (e, gs) => {
      const t = touchesOf(e);
      if (t.length >= 2) {
        if (g.current.mode !== 'pinch') startPinch(e);
        const d = Math.max(10, Math.abs(t[0].pageX - t[1].pageX));
        const s0 = g.current.win0.b - g.current.win0.a;
        const s = s0 * (g.current.d0 / d);
        const cx = (t[0].locationX + t[1].locationX) / 2;
        const sp = Math.max(live.current.MIN, Math.min(24, s));
        setWin(clampWin(g.current.c0 - (cx / Math.max(1, live.current.w)) * sp, sp));
        return;
      }
      if (g.current.mode !== 'scrub') return;
      if (Math.abs(gs.dx) > 6) g.current.moved = true;
      setSel(hAt(g.current.sx + gs.dx));
    },
    onPanResponderRelease: () => { g.current.mode = 'none'; },
    onPanResponderTerminate: () => { g.current.mode = 'none'; setSel(null); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  // Web: mouse por cima mostra o valor; ctrl + roda (pinça do trackpad) dá zoom; roda na horizontal anda pela janela
  const box = useRef<unknown>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = box.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const xIn = (ev: MouseEvent) => ev.clientX - el.getBoundingClientRect().left;
    const move = (ev: MouseEvent) => { if (g.current.mode === 'none') setSel(hAt(xIn(ev))); };
    const leave = () => { if (g.current.mode === 'none') setSel(null); };
    const wheel = (ev: WheelEvent) => {
      const wn = live.current.win, s = wn.b - wn.a;
      if (ev.ctrlKey) {
        ev.preventDefault();
        const c = hAt(xIn(ev)), ns = s * Math.exp(ev.deltaY * 0.01);
        const sp = Math.max(live.current.MIN, Math.min(24, ns));
        setWin(clampWin(c - (xIn(ev) / Math.max(1, live.current.w)) * sp, sp));
      } else if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) && s < 24) {
        ev.preventDefault();
        setWin(clampWin(wn.a + (ev.deltaX / Math.max(1, live.current.w)) * s, s));
      }
    };
    el.addEventListener('mousemove', move);
    el.addEventListener('mouseleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('mousemove', move); el.removeEventListener('mouseleave', leave); el.removeEventListener('wheel', wheel); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w]);

  // ---------- eixo de horas ----------
  const step = TICK_STEPS.find((m) => (span * 60) / m <= 6) ?? 360;
  const ticks: number[] = [];
  for (let m = Math.ceil((win.a * 60) / step) * step; m <= win.b * 60 + 0.01; m += step) ticks.push(m / 60);

  // ---------- resumo do cabeçalho ----------
  const u = tr(unit);
  let head: { main: string; sub: string };
  if (selInfo) head = { main: selInfo.v != null ? `${fmt(selInfo.v)} ${u}` : tr('No reading'), sub: selInfo.label };
  else if (kind === 'line') {
    const vs = vis.map((p) => p.v);
    head = vs.length ? { main: `${fmt(Math.min(...vs))}–${fmt(Math.max(...vs))} ${u}`, sub: zoomed ? `${hhmm(win.a)}–${hhmm(win.b)}` : tr('Whole day') } : { main: tr('No reading'), sub: zoomed ? `${hhmm(win.a)}–${hhmm(win.b)}` : tr('Whole day') };
  } else {
    const tot = visBars.reduce((s, x) => s + (x.v ?? 0), 0);
    head = { main: `${fmt(tot)} ${u}`, sub: zoomed ? `${hhmm(win.a)}–${hhmm(win.b)}` : tr('Whole day') };
  }

  // Linha em pedaços (buraco onde ficou mais de 20 min sem leitura)
  const segs: string[] = [];
  if (kind === 'line' && w > 0) {
    let cur: string[] = [];
    vis.forEach((p, i) => {
      if (i > 0 && p.t - vis[i - 1].t > GAP_MS) { if (cur.length) segs.push(cur.join(' ')); cur = []; }
      cur.push(`${xOf(p.h).toFixed(1)},${yOf(p.v).toFixed(1)}`);
    });
    if (cur.length) segs.push(cur.join(' '));
  }
  const bw = w / span; // largura de 1 h

  return (
    <View testID={testID} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PlainText numberOfLines={1} style={{ fontSize: 17, fontWeight: '800', color: sel != null ? color : colors.text, fontVariant: ['tabular-nums'] }}>{head.main}</PlainText>
          <PlainText numberOfLines={1} style={{ fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{head.sub}</PlainText>
        </View>
        {zoomed && (
          <Pressable onPress={() => { setWin({ a: 0, b: 24 }); setSel(null); }} hitSlop={8} testID={testID ? `${testID}-reset` : undefined}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.primarySoft }}>
            <Ionicons name="contract-outline" size={14} color={colors.primary} />
            <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>Whole day</Text>
          </Pressable>
        )}
      </View>

      <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <Svg width={w} height={height}>
            {ticks.map((h) => <Line key={h} x1={xOf(h)} x2={xOf(h)} y1={0} y2={height} stroke={colors.border} strokeWidth={1} />)}
            {kind === 'bars' && visBars.map((x) => x.v != null && x.v > 0 && (
              <Rect key={x.i} x={xOf(x.i) + Math.min(3, bw * 0.12)} width={Math.max(1, bw - Math.min(6, bw * 0.24))} y={yOf(x.v)} height={height - yOf(x.v)} rx={Math.min(4, bw / 4)}
                fill={color} opacity={sel == null || Math.floor(sel) === x.i ? 1 : 0.35} />
            ))}
            {refLine && kind === 'line' && refLine.v >= lo && refLine.v <= hi && (
              <Line x1={0} x2={w} y1={yOf(refLine.v)} y2={yOf(refLine.v)} stroke={colors.muted} strokeWidth={1.2} strokeDasharray="4 4" />
            )}
            {segs.map((s, i) => <Polyline key={i} points={s} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
            {selH != null && (
              <>
                <Line x1={xOf(selH)} x2={xOf(selH)} y1={0} y2={height} stroke={colors.text} strokeOpacity={0.55} strokeWidth={1.5} />
                {kind === 'line' && selInfo?.v != null && <Circle cx={xOf(selH)} cy={yOf(selInfo.v)} r={5} fill={color} stroke={colors.surface} strokeWidth={2} />}
              </>
            )}
          </Svg>
        )}
        {refLine && kind === 'line' && w > 0 && refLine.v >= lo && refLine.v <= hi && (
          <View pointerEvents="none" style={{ position: 'absolute', right: 2, top: Math.max(0, yOf(refLine.v) - 16) }}>
            <PlainText numberOfLines={1} style={{ fontSize: 10, color: colors.muted }}>{refLine.label}</PlainText>
          </View>
        )}
        {/* Camada que recebe o toque (por cima do desenho, para a posição do dedo ser sempre a do gráfico) */}
        <View ref={box as never} {...pr.panHandlers} testID={testID ? `${testID}-touch` : undefined} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      </View>

      <View style={{ height: 14 }}>
        {w > 0 && ticks.map((h) => (
          <PlainText key={h} numberOfLines={1} style={{ position: 'absolute', width: 40, textAlign: 'center', left: Math.max(-4, Math.min(w - 36, xOf(h) - 20)), fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] }}>
            {step >= 60 ? pad(Math.round(h) % 25) : hhmm(h)}
          </PlainText>
        ))}
      </View>
      <Text numberOfLines={2} style={{ fontSize: 11, color: colors.faint }}>Drag to see each moment. Pinch to zoom.</Text>
    </View>
  );
}
