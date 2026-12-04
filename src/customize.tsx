/* eslint-disable react-hooks/refs -- o PanResponder precisa sobreviver aos re-renders, então lê as props mais novas por refs (mesmo padrão do ReorderList do Reps) */
/**
 * Personalizar a tela Hoje como na tela inicial do iPhone/Android: segurar um cartão faz todos tremerem; cada um ganha um "−" para
 * ocultar e pode ser arrastado (segurar e arrastar) ou movido pelas setas. O que foi oculto vai para uma bandeja com "+" para voltar.
 * Serve para cartões inteiros e para os indicadores da grade (a lógica é a mesma: retângulos medidos e teste de acerto).
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './host';
import { colors, radius } from './host';

/** Tempo segurando parado até o item "levantar" (antes disso o gesto é da rolagem) e quanto o dedo pode mexer nesse tempo. */
const HOLD_MS = 110;
const SLOP = 10;

/** Ordem salva primeiro (só ids que ainda existem), depois os ids novos na ordem padrão. */
export function applyOrder(defaults: string[], saved?: string[]): string[] {
  const known = (saved ?? []).filter((k, i, a) => defaults.includes(k) && a.indexOf(k) === i);
  return [...known, ...defaults.filter((k) => !known.includes(k))];
}
/** Tira `key` de onde está e coloca na posição de `toKey`. */
export function moveKey(order: string[], key: string, toKey: string): string[] {
  const from = order.indexOf(key), to = order.indexOf(toKey);
  if (from < 0 || to < 0 || from === to) return order;
  const next = order.slice();
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}
/** Troca `key` com o vizinho de cima (-1) ou de baixo (+1). */
export function shiftKey(order: string[], key: string, dir: -1 | 1): string[] {
  const i = order.indexOf(key), j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = order.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

type Rect = { x: number; y: number; w: number; h: number };
export type Sortable = {
  dragKey: string | null; overKey: string | null;
  rects: { current: Record<string, Rect> };
  pos: Animated.ValueXY;
  begin: (key: string) => void;
  end: () => void;
  setOver: (key: string | null) => void;
  move: { current: (key: string, toKey: string) => void };
};

/** Estado do arrastar de um conjunto de itens (um por lista: cartões, indicadores). `onMove(key, toKey)` é chamado ao soltar sobre outro item. */
export function useSortable(onMove: (key: string, toKey: string) => void): Sortable {
  const rects = useRef<Record<string, Rect>>({});
  const pos = useRef(new Animated.ValueXY()).current;
  const move = useRef(onMove);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  useEffect(() => { move.current = onMove; });
  return {
    dragKey, overKey, rects, pos, move,
    begin: (key) => { pos.setValue({ x: 0, y: 0 }); setDragKey(key); setOverKey(null); },
    end: () => { setDragKey(null); setOverKey(null); pos.setValue({ x: 0, y: 0 }); },
    setOver: setOverKey,
  };
}

/** Item sob o centro do item arrastado (deslocado dx, dy). */
function hit(rects: Record<string, Rect>, key: string, dx: number, dy: number): string | null {
  const r = rects[key];
  if (!r) return null;
  const cx = r.x + r.w / 2 + dx, cy = r.y + r.h / 2 + dy;
  for (const [k, o] of Object.entries(rects)) {
    if (k !== key && cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h) return k;
  }
  return null;
}

/** Tremidinha dos ícones em modo de edição (rotação de ±0,9°, cada item com um ritmo um pouco diferente). Sem movimento se o sistema pediu menos animação. */
export function Jiggle({ on, seed = 0, style, children }: { on: boolean; seed?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {}); }, []);
  const run = on && !still;
  useEffect(() => {
    if (!run) { v.stopAnimation(); v.setValue(0); return; }
    const dur = 105 + (seed % 4) * 13;
    const ease = Easing.inOut(Easing.quad);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: dur, easing: ease, useNativeDriver: true }),
      Animated.timing(v, { toValue: -1, duration: dur * 2, easing: ease, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: dur, easing: ease, useNativeDriver: true }),
    ]));
    const t = setTimeout(() => loop.start(), (seed % 5) * 27);
    return () => { clearTimeout(t); loop.stop(); };
  }, [run, seed, v]);
  const rotate = v.interpolate({ inputRange: [-1, 1], outputRange: ['-0.9deg', '0.9deg'] });
  return <Animated.View style={[style, run && { transform: [{ rotate }] }]}>{children}</Animated.View>;
}

function RoundBtn({ icon, color, bg, onPress, label, size = 26, disabled, testID }: { icon: React.ComponentProps<typeof Ionicons>['name']; color: string; bg: string; onPress: () => void; label: string; size?: number; disabled?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} testID={testID}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}>
      <Ionicons name={icon} size={size * 0.62} color={color} />
    </Pressable>
  );
}

/**
 * Um item que pode ser personalizado. Fora do modo de edição só mostra o conteúdo (e `onLongPress` entra no modo). Em edição: treme,
 * ganha o "−" (`onHide`), as setas (`onShift`) e pode ser levantado e arrastado (`drag`); o conteúdo deixa de receber toques.
 */
export function EditItem({ id, sort, editing, drag = true, contains = false, seed = 0, onHide, onShift, canUp = true, canDown = true, onLongPress, style, children, testID }: {
  id: string; sort: Sortable; editing: boolean; drag?: boolean; /** o conteúdo tem itens próprios que tremem e arrastam (a grade): este item não treme nem bloqueia os toques dos filhos */ contains?: boolean; seed?: number; onHide?: () => void; onShift?: (dir: -1 | 1) => void; canUp?: boolean; canDown?: boolean;
  onLongPress?: () => void; style?: StyleProp<ViewStyle>; children: ReactNode; testID?: string;
}) {
  const live = useRef({ id, editing, drag });
  useEffect(() => { live.current = { id, editing, drag }; });
  const armed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pan] = useState(() => {
    const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; const was = armed.current; armed.current = false; return was; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.editing && live.current.drag,
      onMoveShouldSetPanResponder: () => armed.current,
      onShouldBlockNativeResponder: () => false,
      onPanResponderTerminationRequest: () => !armed.current,
      onPanResponderGrant: () => {
        stop();
        timer.current = setTimeout(() => { timer.current = null; armed.current = true; sort.begin(live.current.id); }, HOLD_MS);
      },
      onPanResponderMove: (_e, g) => {
        if (armed.current) {
          sort.pos.setValue({ x: g.dx, y: g.dy });
          sort.setOver(hit(sort.rects.current, live.current.id, g.dx, g.dy));
        } else if (timer.current && (Math.abs(g.dx) > SLOP || Math.abs(g.dy) > SLOP)) stop();
      },
      onPanResponderRelease: (_e, g) => {
        if (!stop()) return;
        const to = hit(sort.rects.current, live.current.id, g.dx, g.dy);
        sort.end();
        if (to) sort.move.current(live.current.id, to);
      },
      onPanResponderTerminate: () => { if (stop()) sort.end(); },
    });
  });

  const lifted = sort.dragKey === id;
  const over = sort.overKey === id && sort.dragKey !== id;
  const onLayout = (e: LayoutChangeEvent) => { const { x, y, width, height } = e.nativeEvent.layout; sort.rects.current[id] = { x, y, w: width, h: height }; };
  return (
    <Animated.View
      testID={testID}
      onLayout={onLayout}
      {...(editing && drag ? pan.panHandlers : {})}
      style={[style, { zIndex: lifted ? 30 : 0 }, lifted && { transform: [...sort.pos.getTranslateTransform(), { scale: 1.03 }], opacity: 0.95, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, ({ userSelect: 'none' } as object)]}
    >
      <Jiggle on={editing && !lifted && !contains} seed={seed}>
        <View pointerEvents={editing && !contains ? 'none' : 'auto'} style={over ? { opacity: 0.55 } : undefined}>
          {!editing && onLongPress ? <Pressable onLongPress={onLongPress} delayLongPress={380} accessible={false}>{children}</Pressable> : children}
        </View>
        {editing && over && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.primary, borderStyle: 'dashed' }} />}
        {editing && !!onHide && <View style={{ position: 'absolute', left: -6, top: -6 }}><RoundBtn icon="remove" color="#fff" bg={colors.danger} label="Hide" onPress={onHide} testID={`hide-${id}`} /></View>}
        {editing && !!onShift && (
          <View style={{ position: 'absolute', right: 8, top: 8, flexDirection: 'row', gap: 6 }}>
            <RoundBtn icon="chevron-up" color={colors.text} bg={colors.border} label="Move up" onPress={() => onShift(-1)} disabled={!canUp} testID={`up-${id}`} />
            <RoundBtn icon="chevron-down" color={colors.text} bg={colors.border} label="Move down" onPress={() => onShift(1)} disabled={!canDown} testID={`down-${id}`} />
          </View>
        )}
      </Jiggle>
    </Animated.View>
  );
}

/** Bandeja do que está oculto, com "+" para voltar à tela. */
export function HiddenTray({ items, onShow, onReset }: { items: { id: string; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; color: string }[]; onShow: (id: string) => void; onReset: () => void }) {
  return (
    <View testID="health-hidden" style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>Hidden</Text>
      {items.length === 0 ? (
        <Text style={{ fontSize: 13, color: colors.muted }}>Nothing hidden. Tap the minus on a card to hide it.</Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {items.map((it) => (
            <Pressable key={it.id} onPress={() => onShow(it.id)} testID={`show-${it.id}`} accessibilityRole="button" accessibilityLabel={`Show ${it.label}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingLeft: 8, paddingRight: 12, borderRadius: 999, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }}>
              <Ionicons name="add-circle" size={20} color={colors.success} />
              <Ionicons name={it.icon} size={15} color={it.color} />
              <Text numberOfLines={1} style={{ fontSize: 13, color: colors.text }}>{it.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Pressable onPress={onReset} hitSlop={8} testID="health-layout-reset"><Text style={{ fontSize: 13, fontWeight: '600', color: colors.primary }}>Reset layout</Text></Pressable>
    </View>
  );
}
