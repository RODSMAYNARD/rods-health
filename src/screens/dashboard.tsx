/**
 * Saúde > Painel de widgets (2026-12-05): como o painel do relógio de referência. Cada widget é uma métrica em uma das 5 variações.
 * Editar: lápis em cada widget (Variação, Duplicar, Excluir), "Adicionar widget" (lista de métricas e as variações de cada uma),
 * "Descartar alterações" e "Concluído". O painel fica só no aparelho (`dash` no estado da Saúde).
 */
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { METRIC, METRICS, DEFAULT_DASH, hasDataFor, type Ctx, type MetricDef } from '../catalog';
import { dayKey, setDash, setSample, todayKey, useHealth, type DashItem } from '../health';
import { Btn, colors, Header, IconButton, radius, Screen, Text, TextLink, toDisplayDist, toDisplayWeight, tr, useHealthProfile } from '../host';
import { ActivityRings, fmtNum } from '../kit';
import { Widget, type WSpec } from '../widgets';

const uid = () => Math.random().toString(36).slice(2, 9);
const nVariants = (m: MetricDef) => m.variants ?? 5;
const isFull = (m: MetricDef, v: number) => (m.special === 'goals' ? v <= 2 : m.special === 'day24' ? v <= 2 : v >= 4);

/** Metas em anéis (3 variações) e 24 horas (3 variações): widgets especiais. */
function GoalsWidget({ c, v, onPress }: { c: Ctx; v: number; onPress?: () => void }) {
  const d = c.days.find((x) => x.date === c.sel);
  const items = [
    { label: tr('Steps'), color: '#22C55E', val: d?.steps, goal: c.goals.steps, txt: `${fmtNum(d?.steps)} / ${fmtNum(c.goals.steps)}` },
    { label: tr('Distance'), color: '#F0A23A', val: d?.distanceM, goal: 5000, txt: `${fmtNum(c.toDist(d?.distanceM ?? 0), 1)} / ${fmtNum(c.toDist(5000), 0)} ${c.units.distance}` },
    { label: tr('Active time'), color: '#9B51E0', val: d?.exerciseMin, goal: c.goals.exerciseMin, txt: `${fmtNum(d?.exerciseMin)} / ${fmtNum(c.goals.exerciseMin)} min` },
    { label: tr('Sleep'), color: '#1E9BF0', val: d?.sleepMin, goal: c.goals.sleepMin, txt: `${Math.floor((d?.sleepMin ?? 0) / 60)}h ${Math.round((d?.sleepMin ?? 0) % 60)}m / ${Math.round(c.goals.sleepMin / 60)}h` },
  ];
  const rings = <ActivityRings size={v === 1 ? 230 : v === 2 ? 100 : 130} rings={items.map((x) => ({ value: (x.val ?? 0) / Math.max(1, x.goal), color: x.color }))} />;
  const legend = (txt: boolean) => items.map((x) => (
    <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: x.color }} />
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: colors.muted }}>{x.label}</Text>
      {txt && <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{x.txt}</Text>}
    </View>
  ));
  const head = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Ionicons name="checkmark-done" size={16} color={colors.muted} />
      <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted }}>{tr('Goals')}</Text>
    </View>
  );
  return (
    <Pressable onPress={onPress} style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }}>
      {head}
      {v === 1 && <View style={{ alignItems: 'center', gap: 12 }}>{rings}<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>{items.map((x) => <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: x.color }} /><Text style={{ fontSize: 12, color: colors.muted }}>{x.label}</Text></View>)}</View></View>}
      {v === 2 && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>{rings}<View style={{ flex: 1, gap: 6 }}>{legend(true)}</View></View>}
      {v === 3 && <View style={{ alignItems: 'center', gap: 10 }}>{rings}<View style={{ alignSelf: 'stretch', gap: 4 }}>{legend(false)}</View></View>}
    </Pressable>
  );
}

function DayWidget({ c, v, onPress }: { c: Ctx; v: number; onPress?: () => void }) {
  const d = c.days.find((x) => x.date === c.sel);
  const segs = d?.stages ?? [];
  const col = { awake: '#FF9F5A', light: '#1E9BF0', deep: '#0B57A6', rem: '#E040C8' } as const;
  const dayStart = new Date(`${c.sel}T00:00:00`).getTime();
  const f = (ms: number) => Math.max(0, Math.min(1, (ms - dayStart) / 86400000));
  const nowF = c.isToday ? f(Date.now()) : 1;
  const size = v === 1 ? 220 : 110;
  return (
    <Pressable onPress={onPress} style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="calendar-outline" size={16} color={colors.muted} />
        <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted }}>{tr('24 Hours')}</Text>
      </View>
      {v === 2 ? (
        <View>
          <View style={{ height: 28, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' }}>
            {segs.map((s, i) => <View key={i} style={{ position: 'absolute', left: `${f(s.a) * 100}%`, width: `${Math.max(0.5, (f(s.b) - f(s.a)) * 100)}%`, top: 0, bottom: 0, backgroundColor: col[s.s] }} />)}
            <View style={{ position: 'absolute', left: `${nowF * 100}%`, width: 2, top: 0, bottom: 0, backgroundColor: colors.text }} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>{['00', '06', '12', '18', '24'].map((l) => <Text key={l} style={{ fontSize: 11, color: colors.muted }}>{l}</Text>)}</View>
        </View>
      ) : (
        <View style={{ alignItems: 'center' }}>
          <ActivityRings size={size} rings={[{ value: nowF, color: colors.border }, { value: d?.sleepMin ? Math.min(1, d.sleepMin / 480) : 0, color: '#1E9BF0' }]} />
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' }}><Text style={{ fontSize: v === 1 ? 20 : 14, fontWeight: '800', color: colors.text }}>{new Date().getHours()}h</Text></View>
        </View>
      )}
    </Pressable>
  );
}

export default function HealthDashboard() {
  const h = useHealth();
  const { profile } = useHealthProfile();
  const units = profile.units;
  const [cw, setCw] = useState(0);
  const [sel, setSel] = useState(todayKey);
  const [draft, setDraft] = useState<DashItem[] | null>(null); // não nulo = modo edição
  const [menu, setMenu] = useState<string | null>(null);
  const [pick, setPick] = useState<{ metric?: string; changing?: string } | null>(null); // lista/variações
  const editing = draft != null;
  const items: DashItem[] = draft ?? h.dash ?? DEFAULT_DASH.map((x) => ({ id: `d-${x.m}`, m: x.m, v: x.v }));
  const ctx: Ctx = useMemo(() => ({
    days: h.days, today: h.today, goals: h.goals, sel, isToday: sel === todayKey(), units,
    toDist: (m) => toDisplayDist(m, units), toWeight: (kg) => toDisplayWeight(kg, units),
  }), [h.days, h.today, h.goals, sel, units]);
  const half = cw > 0 ? Math.floor((cw - 12) / 2) - 1 : 150;

  const shiftDay = (n: number) => { const d = new Date(`${sel}T12:00:00`); d.setDate(d.getDate() + n); const k = dayKey(d); if (k <= todayKey()) setSel(k); };
  const edit = () => setDraft(items);
  const done = () => { if (draft) setDash(draft); setDraft(null); setMenu(null); };
  const discard = () => { setDraft(null); setMenu(null); setPick(null); };
  const upd = (f: (a: DashItem[]) => DashItem[]) => setDraft((d) => f(d ?? items));

  // ---- Seletor: lista de métricas > variações da métrica ----
  if (pick) {
    const m = pick.metric ? METRIC(pick.metric) : undefined;
    const choose = (variant: number) => {
      if (pick.changing) upd((a) => a.map((x) => (x.id === pick.changing ? { ...x, v: variant } : x)));
      else upd((a) => [...a, { id: uid(), m: m!.id, v: variant }]);
      setPick(null);
    };
    return (
      <Screen>
        <Header title={m ? m.label : 'Add widget'} right={<TextLink title="Back" onPress={() => (pick.metric && !pick.changing ? setPick({}) : setPick(null))} testID="dash-pick-back" />} />
        <ScrollView onLayout={(e) => setCw(e.nativeEvent.layout.width - 32)} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40, flexDirection: 'row', flexWrap: 'wrap' }} testID="dash-pick">
          {!m && (() => {
            const ok = METRICS.filter((x) => hasDataFor(x, ctx)), no = METRICS.filter((x) => !hasDataFor(x, ctx));
            const row = (x: MetricDef) => (
              <Pressable key={x.id} onPress={() => setPick({ metric: x.id })} testID={`dash-add-${x.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
                <Ionicons name={x.icon} size={24} color={colors.text} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{x.label}</Text>
                  <Text style={{ fontSize: 13, color: colors.muted }}>{nVariants(x)} {tr('variants')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.faint} />
              </Pressable>
            );
            return <>{ok.map(row)}<Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginTop: 8 }}>{tr('No data yet')}</Text>{no.map(row)}</>;
          })()}
          {m && Array.from({ length: nVariants(m) }, (_, i) => i + 1).map((variant) => (
            <View key={variant} style={{ width: isFull(m, variant) ? '100%' : half }}>
              {m.special === 'goals' ? <GoalsWidget c={ctx} v={variant} onPress={() => choose(variant)} />
                : m.special === 'day24' ? <DayWidget c={ctx} v={variant} onPress={() => choose(variant)} />
                : <Widget spec={m.build(ctx)} variant={variant} onPress={() => choose(variant)} testID={`dash-variant-${variant}`} />}
            </View>
          ))}
        </ScrollView>
      </Screen>
    );
  }

  const cards = items.map((it) => {
    const m = METRIC(it.m);
    if (!m) return null;
    const full = isFull(m, it.v);
    const node = m.special === 'goals' ? <GoalsWidget c={ctx} v={it.v} onPress={() => router.push(m.to)} />
      : m.special === 'day24' ? <DayWidget c={ctx} v={it.v} onPress={() => router.push(m.to)} />
      : <Widget spec={m.build(ctx) as WSpec} variant={it.v} onPress={editing ? undefined : () => router.push(m.to)} onLongPress={editing ? undefined : edit} testID={`widget-${it.id}`} />;
    return (
      <View key={it.id} style={{ width: full ? '100%' : half }}>
        <View style={editing ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.faint, borderRadius: radius.lg + 2 } : undefined}>{node}</View>
        {editing && (
          <Pressable onPress={() => setMenu(menu === it.id ? null : it.id)} testID={`widget-edit-${it.id}`} style={{ position: 'absolute', top: 8, right: 8, width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary + '22', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="pencil" size={18} color={colors.primary} />
          </Pressable>
        )}
        {editing && menu === it.id && (
          <View style={{ position: 'absolute', top: 50, right: 8, zIndex: 10, minWidth: 170, backgroundColor: colors.card ?? colors.surface, borderRadius: 12, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, elevation: 8, borderWidth: 1, borderColor: colors.border }}>
            {([
              ['Variant', () => { setMenu(null); setPick({ metric: it.m, changing: it.id }); }],
              ['Duplicate', () => { upd((a) => { const i = a.findIndex((x) => x.id === it.id); const c2 = [...a]; c2.splice(i + 1, 0, { ...it, id: uid() }); return c2; }); setMenu(null); }],
              ['Delete', () => { upd((a) => a.filter((x) => x.id !== it.id)); setMenu(null); }],
            ] as [string, () => void][]).map(([t, f]) => (
              <Pressable key={t} onPress={f} testID={`widget-menu-${t.toLowerCase()}`} style={{ paddingHorizontal: 16, paddingVertical: 12 }}><Text style={{ fontSize: 16, color: t === 'Delete' ? colors.danger : colors.text }}>{t}</Text></Pressable>
            ))}
          </View>
        )}
      </View>
    );
  });

  return (
    <Screen>
      <Header title={editing ? 'Edit dashboard' : 'Dashboard'} right={editing ? undefined : <IconButton name="create-outline" onPress={edit} testID="dash-edit" />} />
      {!h.hasData ? (
        <View style={{ padding: 24, gap: 12, alignItems: 'center' }}>
          <Text style={{ fontSize: 16, color: colors.muted, textAlign: 'center' }}>Connect your watch or band to see your widgets.</Text>
          <Btn title="Try with sample data" icon="flask-outline" variant="secondary" onPress={() => setSample(true)} />
        </View>
      ) : (
        <ScrollView testID="health-dashboard" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: editing ? 120 : 40 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
            <IconButton name="chevron-back" onPress={() => shiftDay(-1)} testID="dash-prev" />
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{new Date(`${sel}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
            <IconButton name="chevron-forward" onPress={() => shiftDay(1)} testID="dash-next" />
          </View>
          <View onLayout={(e) => setCw(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{cards}</View>
        </ScrollView>
      )}
      {editing && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 10, paddingBottom: 18 }}>
          {([['arrow-undo', 'Discard changes', discard, 'dash-discard'], ['add', 'Add widget', () => setPick({}), 'dash-add'], ['checkmark', 'Done', done, 'dash-done']] as [any, string, () => void, string][]).map(([ic, t, f, id]) => (
            <Pressable key={t} onPress={f} testID={id} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <Ionicons name={ic} size={26} color={colors.text} />
              <Text style={{ fontSize: 13, color: colors.text, textAlign: 'center' }}>{t}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </Screen>
  );
}
