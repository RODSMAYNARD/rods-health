/* eslint-disable react-hooks/refs, react-hooks/immutability -- os retângulos e medidores ficam em refs do useSortable; o PanResponder precisa sobreviver aos re-renders, então lê as props mais novas por refs (mesmo padrão do ReorderList do Reps) */
/**
 * Editar o painel da tela Hoje como a tela inicial do iPhone/Android: no modo de edição todos os itens tremem, cada um ganha o
 * pincel (Variant, Configuration, Duplicate, Delete) e muda de lugar segurando e arrastando. Sem setas nem "−": é tudo pelo gesto e pelo pincel.
 */
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { tr } from './host';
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

type Rect = { x: number; y: number; w: number; h: number };
export type Sortable = {
  dragKey: string | null; overKey: string | null;
  rects: { current: Record<string, Rect> };
  /** Cada item registra como se medir na tela; tudo é medido de novo quando um item levanta (a posição muda depois de reordenar). */
  measures: { current: Record<string, () => void> };
  pos: Animated.ValueXY;
  begin: (key: string) => void;
  end: () => void;
  setOver: (key: string | null) => void;
  move: { current: (key: string, toKey: string) => void };
};

/** Estado do arrastar de um conjunto de itens (um por lista: cartões, indicadores). `onMove(key, toKey)` é chamado ao soltar sobre outro item. */
export function useSortable(onMove: (key: string, toKey: string) => void): Sortable {
  const rects = useRef<Record<string, Rect>>({});
  const measures = useRef<Record<string, () => void>>({});
  const pos = useRef(new Animated.ValueXY()).current;
  const move = useRef(onMove);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  useEffect(() => { move.current = onMove; });
  return useMemo<Sortable>(() => ({
    dragKey, overKey, rects, measures, pos, move,
    begin: (key) => { Object.values(measures.current).forEach((f) => f()); pos.setValue({ x: 0, y: 0 }); setDragKey(key); setOverKey(null); },
    end: () => { setDragKey(null); setOverKey(null); pos.setValue({ x: 0, y: 0 }); },
    setOver: setOverKey,
  }), [dragKey, overKey, pos]);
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
 * Um item do painel. Fora do modo de edição só mostra o conteúdo (e `onLongPress` entra no modo). Em edição: treme, ganha o pincel
 * (`onEdit`) e é levantado e arrastado segurando; o conteúdo deixa de receber toques.
 */
export function EditItem({ id, sort, editing, seed = 0, onEdit, onLongPress, style, children, testID, editLabel }: {
  id: string; sort: Sortable; editing: boolean; seed?: number; /** pincel: Variant, Configuration, Duplicate, Delete */ onEdit?: () => void;
  onLongPress?: () => void; style?: StyleProp<ViewStyle>; children: ReactNode; testID?: string; editLabel?: string;
}) {
  const live = useRef({ id, editing });
  useEffect(() => { live.current = { id, editing }; });
  const armed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<React.ElementRef<typeof View>>(null);
  const [pan] = useState(() => {
    const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; const was = armed.current; armed.current = false; return was; };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.editing,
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

  // Posição na tela (mesma referência para todos os itens); item que saiu da lista deixa de ser alvo
  // Depende só das refs (fixas): se dependesse de `sort`, cada render (começar o arrasto, passar por cima) apagava as medidas
  const { rects, measures } = sort;
  useEffect(() => {
    measures.current[id] = () => box.current?.measureInWindow((x, y, w, h) => { rects.current[id] = { x, y, w, h }; });
    return () => { delete measures.current[id]; delete rects.current[id]; };
  }, [id, rects, measures]);

  const lifted = sort.dragKey === id;
  const over = sort.overKey === id && sort.dragKey !== id;
  return (
    <Animated.View
      ref={box}
      testID={testID}
      {...(editing ? pan.panHandlers : {})}
      style={[style, { zIndex: lifted ? 30 : 0 }, lifted && { transform: [...sort.pos.getTranslateTransform(), { scale: 1.03 }], opacity: 0.95, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, ({ userSelect: 'none' } as object)]}
    >
      <Jiggle on={editing && !lifted} seed={seed}>
        <View pointerEvents={editing ? 'none' : 'auto'} style={over ? { opacity: 0.55 } : undefined}>
          {!editing && onLongPress ? <Pressable onLongPress={onLongPress} delayLongPress={380} accessible={false}>{children}</Pressable> : children}
        </View>
        {editing && over && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.primary, borderStyle: 'dashed' }} />}
        {editing && !!onEdit && <View style={{ position: 'absolute', right: -6, top: -6 }}><RoundBtn icon="brush" color="#fff" bg={colors.primary} size={30} label={editLabel ?? tr('Edit widget')} onPress={onEdit} testID={`edit-${id}`} /></View>}
      </Jiggle>
    </Animated.View>
  );
}
