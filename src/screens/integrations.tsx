import { MC } from '../kit';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { RecoveryCard } from '../cards';
import { SyncNow } from '../origin';
import { Text, withApp } from '../host';
import { BarChart, Btn, Dialog, Header, Screen, Section, Toggle } from '../host';
import { connect, DEVICES, type HealthSource, sampleAllowed, setSample, disconnect, getStatus, installHealthConnect, openSystemSettings, PROVIDER, PROVIDER_NAME, setWriteWorkouts, useHealth, writesWorkouts, type Status } from '../health';
import { locale, tr } from '../host';
import { colors, radius, hasBand, routes } from '../host';
import { router, type Href } from 'expo-router';

/** Quem escreveu dados no Health Connect: a pulseira aparece pelo app dela (QWatch, Gadgetbridge...). */
function SourcesList({ sources }: { sources?: HealthSource[] }) {
  if (!sources?.length) {
    return <Text style={{ paddingHorizontal: 16, color: colors.muted, fontSize: 13 }}>No data received yet. Open your band's app, sync it, then tap Sync now.</Text>;
  }
  return (
    <View style={{ paddingHorizontal: 16, gap: 10 }}>
      {sources.map((s) => (
        <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md, backgroundColor: colors.surface }}>
          <Ionicons name="watch-outline" size={22} color={colors.text} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>{s.name}{s.device ? ` · ${s.device}` : ''}</Text>
            <Text style={{ fontSize: 12, color: colors.muted }}>{s.kinds.map((k) => (s.lastBy?.[k] ? `${tr(k)} (${new Date(s.lastBy[k]).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })})` : tr(k))).join(', ')}</Text>
            {!!s.lastMs && <Text style={{ fontSize: 12, color: colors.muted }}>{tr('Last data')}: {new Date(s.lastMs).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Wearables: relógios e pulseiras chegam pelo Apple Saúde (iOS) ou Health Connect (Android). */
export default function Integrations() {
  const h = useHealth();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { getStatus().then(setStatus); }, []);

  const onConnect = async () => {
    if (status === 'not-installed' || status === 'needs-update') { installHealthConnect(); return; }
    if (status !== 'ready') { setMsg(status === 'needs-build' ? 'This version of the app was built before wearables support. Install the latest version to connect.' : 'Health data is not available on this device.'); return; }
    setBusy(true);
    const ok = await connect();
    setBusy(false);
    if (!ok) setMsg(`No permission was given. You can allow access in ${PROVIDER_NAME}.`);
  };

  const statusText = !status ? '' : h.connected ? 'Connected' : status === 'ready' ? 'Not connected'
    : status === 'not-installed' ? 'Health Connect is not installed' : status === 'needs-update' ? 'Health Connect needs an update'
    : status === 'needs-build' ? 'Needs the latest app version' : 'Not available on this device';
  const last14 = h.days.slice(-14);
  const sleepBars = last14.map((d) => ({ label: d.date.slice(8), value: Math.round(((d.sleepMin ?? 0) / 60) * 10) / 10 }));

  return (
    <Screen>
      <Header title="Health settings" />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {!PROVIDER ? (
          <>
            <Text style={{ padding: 16, color: colors.muted }}>Devices connect on the iPhone and Android app.</Text>
            {sampleAllowed() && <Toggle label="Show sample data" subtitle="See the Health section with example numbers before connecting a device." value={h.sample} onChange={setSample} />}
          </>
        ) : (
          <>
            <View style={{ padding: 16, gap: 12 }}>
              {hasBand() && <Btn title="Connect band by Bluetooth" icon="bluetooth" variant="secondary" onPress={() => router.push(routes.band as Href)} testID="health-band-pair" />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: MC.healthApp, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="heart" size={26} color="#fff" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{PROVIDER_NAME}</Text>
                  <Text style={{ fontSize: 13, color: h.connected ? colors.success : colors.muted }} testID="health-status">{statusText}</Text>
                </View>
                {!h.connected && <Btn title={status === 'not-installed' || status === 'needs-update' ? 'Install' : 'Connect'} loading={busy} style={{ minHeight: 40 }} onPress={onConnect} testID="health-connect" />}
              </View>
              <Text style={{ color: colors.muted }}>
                {withApp('Reps reads sleep, heart rate, HRV and steps from your device through')} {PROVIDER_NAME}. {tr('Your health data stays on this phone.')}
              </Text>
            </View>

            {h.connected && (
              <>
                <RecoveryCard style={{ marginHorizontal: 16 }} />
                {sleepBars.some((b) => b.value > 0) && (
                  <>
                    <Section title="Sleep (hours)" />
                    <View style={{ paddingHorizontal: 16 }}><BarChart data={sleepBars} highlightLast /></View>
                  </>
                )}
                <Section title="Data sources" />
                <SourcesList sources={h.sources} />
                {writesWorkouts() && (
                  <>
                    <Section title="Options" />
                    <Toggle label={`${tr('Save workouts to')} ${PROVIDER_NAME}`} subtitle="Finished workouts appear in your health app and on your device's activity." value={h.writeWorkouts} onChange={setWriteWorkouts} />
                  </>
                )}
                <View style={{ padding: 16, gap: 10 }}>
                  <SyncNow variant="secondary" icon="sync" />
                  <Btn title={`${tr('Manage permissions in')} ${PROVIDER_NAME}`} variant="secondary" onPress={openSystemSettings} />
                  <Btn title="Disconnect" variant="outline" onPress={disconnect} />
                  {!!h.syncedAt && <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>{tr('Last sync')}: {new Date(h.syncedAt).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>}
                </View>
              </>
            )}

            {!h.connected && sampleAllowed() && (
              <>
                <Section title="Preview" />
                <Toggle label="Show sample data" subtitle="See the Health section with example numbers before connecting a device." value={h.sample} onChange={setSample} />
              </>
            )}
            <Section title="Works with" />
            <View style={{ paddingHorizontal: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DEVICES[PROVIDER].map((d) => (
                <View key={d} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: colors.surface }}><Text style={{ color: colors.text, fontSize: 13 }}>{d}</Text></View>
              ))}
            </View>
            <Text style={{ padding: 16, color: colors.muted, fontSize: 13 }}>
              {Platform.OS === 'ios'
                ? 'Turn on Apple Health sync in your device\'s app (Garmin Connect, Oura, Whoop...). Samsung watches do not send data to iPhone, and Huawei Health only sends workouts and sleep time.'
                : 'In your device\'s app (Fitbit, Samsung Health, Garmin Connect, Oura...), turn on Health Connect sync. Huawei Health does not send data to Health Connect.'}
            </Text>
          </>
        )}
      </ScrollView>
      <Dialog visible={!!msg} title={PROVIDER_NAME} message={msg ?? ''} actions={[{ label: 'Ok', primary: true, onPress: () => setMsg(null) }]} />
    </Screen>
  );
}
