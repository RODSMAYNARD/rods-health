/**
 * Edição do painel da tela Hoje (2026-12-07): menu dos seis pontos (Edit Dashboard / Dashboard Settings), folha do pincel
 * (Variant, Configuration, Duplicate, Delete) e a tela Configuration de cada widget (Devices, Variant, Widget Settings).
 * Tudo aqui só desenha e avisa por callbacks; quem guarda o rascunho e salva é a tela Hoje.
 */
import { Ionicons } from '@expo/vector-icons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { cardOf, itemLabel, kindsOf, settingOf, settingsOf, variantCount, variantName, type Ctx, type WidgetSetting, type WItem } from './catalog';
import { DashWidget, isFullWidget } from './grid';
import { DEVICES, PROVIDER, PROVIDER_NAME, sampleAllowed, type DashItem, type HealthSource } from './health';
import { Btn, colors, Header, locale, PlainText, radius, Screen, Sheet, Text, Toggle, tr } from './host';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** Linha de menu (ícone, texto, explicação e seta). Reaproveitada em todas as folhas do editor. */
export function MenuRow({ icon, label, sub, onPress, danger, disabled, chevron, testID }: {
  icon: Icon; label: string; sub?: string; onPress?: () => void; danger?: boolean; disabled?: boolean; chevron?: boolean; testID?: string;
}) {
  const fg = danger ? colors.danger : colors.text;
  return (
    <Pressable onPress={onPress} disabled={disabled || !onPress} testID={testID} accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: danger ? `${colors.danger}1A` : colors.surface, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={danger ? colors.danger : colors.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: fg }}>{label}</Text>
        {!!sub && <PlainText style={{ fontSize: 13, color: colors.muted }}>{sub}</PlainText>}
      </View>
      {chevron && <Ionicons name="chevron-forward" size={16} color={colors.faint} />}
    </Pressable>
  );
}

/** Seis pontos do cabeçalho. */
export function DashboardMenu({ visible, onClose, onBand, onConnect, onAdd, onEdit, onSettings }: { visible: boolean; onClose: () => void; onBand?: () => void; onConnect?: () => void; onAdd?: () => void; onEdit?: () => void; onSettings?: () => void }) {
  // Menu único da Saúde (botão ⋯/⋮ do cabeçalho): a conexão (o que era a engrenagem) em cima das ações do painel.
  return (
    <Sheet visible={visible} onClose={onClose} title="Health">
      {!!onBand && <MenuRow icon="bluetooth" label="Fitness band" sub={tr('Connect by Bluetooth')} onPress={onBand} testID="health-menu-band" />}
      {!!onConnect && <MenuRow icon="watch-outline" label="Devices and connection" sub={tr('Connect, data sources, disconnect')} onPress={onConnect} testID="health-menu-connect" />}
      {!!onAdd && <MenuRow icon="add" label="Add widget" sub={tr('Choose a new card or widget')} onPress={onAdd} testID="dash-menu-add" />}
      {!!onEdit && <MenuRow icon="brush-outline" label="Edit Dashboard" sub={tr('Move, change and add widgets')} onPress={onEdit} testID="dash-menu-edit" />}
      {!!onSettings && <MenuRow icon="options-outline" label="Dashboard Settings" sub={sampleAllowed() ? tr('Sample data and reset') : tr('Back to the default cards and widgets')} onPress={onSettings} testID="dash-menu-settings" />}
    </Sheet>
  );
}

/** Ajustes gerais do painel. `onReset` já vem confirmado pela tela. */
export function DashboardSettings({ visible, onClose, sample, connected, onSample, onReset }: {
  visible: boolean; onClose: () => void; sample: boolean; connected: boolean; onSample: (v: boolean) => void; onReset: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Dashboard Settings">
      {!connected && sampleAllowed() && <Toggle label="Sample data" subtitle="Fictional data to try the screens" value={sample} onChange={onSample} />}
      <MenuRow icon="refresh" label="Reset dashboard" sub={tr('Back to the default cards and widgets')} onPress={onReset} danger testID="dash-reset" />
    </Sheet>
  );
}

/** Folha do pincel de um item. */
export function WidgetActions({ item, onClose, onVariant, onConfig, onDuplicate, onDelete }: {
  item: DashItem | null; onClose: () => void; onVariant: () => void; onConfig: () => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const n = item ? variantCount(item.m) : 1;
  return (
    <Sheet visible={!!item} onClose={onClose} title={item ? itemLabel(item.m) : ''}>
      {!!item && (
        <View>
          <MenuRow icon="color-palette-outline" label="Variant" sub={n > 1 ? `${variantName(item.m, item.v)} · ${item.v}/${n}` : tr('Only one variant')} onPress={onVariant} disabled={n < 2} chevron testID="dash-act-variant" />
          <MenuRow icon="settings-outline" label="Configuration" sub={tr('Devices, variant and settings')} onPress={onConfig} chevron testID="dash-act-config" />
          {!!item && !cardOf(item.m) && <MenuRow icon="copy-outline" label="Duplicate" onPress={onDuplicate} testID="dash-act-duplicate" />}
          <MenuRow icon="trash-outline" label="Delete" onPress={onDelete} danger testID="dash-act-delete" />
        </View>
      )}
    </Sheet>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.4 }}>{title}</Text>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 4 }}>{children}</View>
    </View>
  );
}
const Note = ({ children }: { children: ReactNode }) => <Text style={{ fontSize: 14, color: colors.muted, paddingVertical: 12 }}>{children}</Text>;
const Divider = () => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;

/**
 * Configuration de um item: prévia, Devices (de onde vêm os números), Variant e Widget Settings (os ajustes próprios
 * vêm de `MetricDef.settings`; enquanto não houver, a seção explica isso).
 */
/** Um ajuste: texto (título), escolha (abre a lista) ou liga/desliga. Dependente de outro desligado = apagado. */
function SettingRow({ st, it, onSet, onChoose }: { st: WidgetSetting; it: WItem; onSet: (id: string, v: string) => void; onChoose: (st: WidgetSetting) => void }) {
  const val = settingOf(it, st.id);
  const off = !!st.requires && settingOf(it, st.requires) !== 'on';
  const icon = (st.icon ?? 'options-outline') as Icon;
  const label = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{st.label}</Text>
      {st.kind === 'choice' && <Text style={{ fontSize: 13, color: colors.muted }}>{val ?? ''}</Text>}
      {!!st.hint && <Text style={{ fontSize: 12, color: colors.muted }}>{st.hint}</Text>}
    </View>
  );
  const ic = <Ionicons name={icon} size={22} color={colors.muted} style={{ width: 26 }} />;
  if (st.kind === 'text') {
    return (
      <View style={{ paddingVertical: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 12 }}>{ic}{label}</View>
        <TextInput
          value={it.s?.[st.id] ?? ''} onChangeText={(t) => onSet(st.id, t)} placeholder={tr(itemLabel(it.m))} placeholderTextColor={colors.faint}
          testID={`dash-set-${st.id}`} maxLength={40}
          style={{ marginLeft: 38, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md ?? 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15, color: colors.text, backgroundColor: colors.bg }}
        />
      </View>
    );
  }
  return (
    <Pressable
      disabled={off} testID={`dash-set-${st.id}`}
      onPress={() => (st.kind === 'choice' ? onChoose(st) : onSet(st.id, val === 'on' ? 'off' : 'on'))}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, opacity: off ? 0.4 : 1 }}
    >
      {ic}{label}
      {st.kind === 'toggle' && <Switch value={val === 'on'} disabled={off} onValueChange={(v) => onSet(st.id, v ? 'on' : 'off')} trackColor={{ true: colors.primary }} />}
      {st.kind === 'choice' && <Ionicons name="chevron-forward" size={16} color={colors.faint} />}
    </Pressable>
  );
}

export function WidgetConfig({ c, item, sources, connected, sample, onClose, onVariant, onConnect, onSet }: {
  c: Ctx; item: WItem; sources: HealthSource[]; connected: boolean; sample: boolean; onClose: () => void; onVariant: () => void; onConnect: () => void;
  /** Muda um ajuste do item (vai para o rascunho; vale ao tocar em Concluído). */ onSet: (id: string, value: string) => void;
}) {
  const [choosing, setChoosing] = useState<WidgetSetting | null>(null);
  const card = cardOf(item.m);
  const kinds = kindsOf(item.m);
  const mine = kinds.length ? sources.filter((s) => s.kinds.some((k) => kinds.includes(k))) : sources;
  const n = variantCount(item.m);
  const settings = settingsOf(item.m, item.v);
  const compatible = PROVIDER ? DEVICES[PROVIDER] : [];
  const when = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <Screen>
        <Header title={itemLabel(item.m)} left="down" onLeft={onClose} />
        <ScrollView testID="dash-config" contentContainerStyle={{ padding: 16, gap: 22, paddingBottom: 40 }}>
          {/* Prévia do jeito que está no painel */}
          <View pointerEvents="none">
            {card ? (
              <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name={card.icon} size={22} color={card.color} />
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: colors.text }}>{card.label}</Text>
              </View>
            ) : (
              <View style={{ alignSelf: 'center', width: isFullWidget(item) ? '100%' : '55%' }}>
                <DashWidget c={c} item={item} />
              </View>
            )}
          </View>

          <Group title={tr('Devices')}>
            <MenuRow icon="phone-portrait-outline" label="All devices" sub={tr('Inherits from the dashboard: every connected device is combined')} />
            <Divider />
            {sample && <Note>{tr('Showing sample data. Connect your device to see your own numbers.')}</Note>}
            {!connected ? (
              <View style={{ paddingVertical: 12, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="link-outline" size={20} color={colors.warn} />
                  <Text style={{ flex: 1, fontSize: 15, color: colors.text }}>{`${tr('Needs connection')}: ${PROVIDER_NAME}`}</Text>
                </View>
                <Btn title="Connect device" icon="watch-outline" onPress={onConnect} testID="dash-config-connect" />
              </View>
            ) : mine.length === 0 ? (
              <Note>{tr('No device has sent this data yet.')}</Note>
            ) : (
              mine.map((s, i) => (
                <View key={s.id}>
                  {i > 0 && <Divider />}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
                    <Ionicons name="watch-outline" size={20} color={colors.success} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <PlainText numberOfLines={1} style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{s.device ?? s.name}</PlainText>
                      <PlainText numberOfLines={2} style={{ fontSize: 12, color: colors.muted }}>{`${tr('Connected')} · ${tr('Last data')}: ${when(s.lastMs)}`}</PlainText>
                    </View>
                  </View>
                </View>
              ))
            )}
            {compatible.length > 0 && (
              <>
                <Divider />
                <View style={{ paddingVertical: 12, gap: 4 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{`${tr('Available through')} ${PROVIDER_NAME}`}</Text>
                  <PlainText style={{ fontSize: 13, color: colors.muted }}>{compatible.join(', ')}</PlainText>
                </View>
              </>
            )}
          </Group>

          <Group title={tr('Variant')}>
            <MenuRow icon="color-palette-outline" label={variantName(item.m, item.v)} sub={n > 1 ? `${tr('Variant')} ${item.v} ${tr('of')} ${n}` : tr('Only one variant')} onPress={n > 1 ? onVariant : undefined} chevron={n > 1} testID="dash-config-variant" />
          </Group>

          <Group title={tr('Widget Settings')}>
            {settings.length === 0 ? (
              <Note>{tr('No settings for this widget yet.')}</Note>
            ) : (
              settings.map((st, i) => (
                <View key={st.id}>
                  {i > 0 && <Divider />}
                  <SettingRow st={st} it={item} onSet={onSet} onChoose={setChoosing} />
                </View>
              ))
            )}
          </Group>
        </ScrollView>
        <Sheet visible={!!choosing} onClose={() => setChoosing(null)} title={choosing?.label ?? ''}>
          {choosing?.options?.map((o) => {
            const on = (settingOf(item, choosing.id) ?? '') === o;
            return (
              <Pressable key={o} onPress={() => { onSet(choosing.id, o); setChoosing(null); }} testID={`dash-opt-${o}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13 }}>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? colors.primary : colors.muted} />
                <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{o}</Text>
              </Pressable>
            );
          })}
        </Sheet>
      </Screen>
    </Modal>
  );
}
