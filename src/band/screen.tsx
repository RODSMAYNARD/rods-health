/**
 * Tela da pulseira (parear, sincronizar, medir), igual no Reps e no ProteinWay. Veio do Reps (src/components/BandScreen.tsx)
 * em 13/12/2026. O app monta a rota com `export { default } from 'rods-health/src/band/screen'` depois do configureHealth
 * e do configureBand. Textos-base em inglês, traduzidos pelo `tr` do app; "Reps" nos textos vira o nome do app.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Platform, ScrollView, Switch, TextInput, View } from 'react-native';
import { MC } from '../kit';
import { Btn, colors, Header, locale, PlainText, radius, Screen, Text, tr, withApp } from '../host';
import { bleAvailable, ensureBlePermissions, isEmptyReadings, measureAll, normalizeAddress, pickDay, shouldAutoMeasure, type AllReadings, type BandDevice, type BloodPressureReading, type HealthBandDriver } from './device';
import { appendReading, appendVitals, bandBackground, vitalsKey, getBandDriver, myBandKeys, pullBandSeries, readHistory, seriesKey, setBandScreenOpen, syncStress, type BackgroundRun } from './store';

type Status = 'idle' | 'searching' | 'connecting' | 'connected';
interface Paired { id: string; name: string }
interface LastSync { at: number; steps: number; distanceM: number; battery: number | null }

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function BandScreen() {
  const driverRef = useRef<HealthBandDriver | null>(null);
  const [supported] = useState(() => bleAvailable());
  const [status, setStatus] = useState<Status>('idle');
  const [paired, setPaired] = useState<Paired | null>(null);
  const [found, setFound] = useState<BandDevice[]>([]);
  const [searched, setSearched] = useState(false);
  const [battery, setBattery] = useState<number | null>(null);
  const [last, setLast] = useState<LastSync | null>(null);
  const [hr, setHr] = useState<number | null>(null);
  const [readings, setReadings] = useState<BloodPressureReading[]>([]);
  const readingsRef = useRef<BloodPressureReading[]>([]);
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  const [busy, setBusy] = useState<'sync' | 'hr' | 'bp' | 'all' | null>(null);
  const [all, setAll] = useState<(AllReadings & { at: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [address, setAddress] = useState('');
  const background = bandBackground();
  const backgroundAvailable = !!background?.available;
  const [bgOn, setBgOn] = useState(true);
  const [bgRun, setBgRun] = useState<BackgroundRun | null>(null);
  const offRef = useRef<(() => void) | null>(null);

  const getDriver = useCallback((): HealthBandDriver | null => {
    if (driverRef.current) return driverRef.current;
    const d = getBandDriver();
    if (!d) return null;
    offRef.current = d.onDisconnected(() => { setStatus('idle'); setError('The band disconnected.'); });
    driverRef.current = d;
    return d;
  }, []);

  const connect = useCallback(async (dev: Paired): Promise<boolean> => {
    setError(null); setStatus('connecting');
    const d = getDriver();
    if (!d) return false;
    try {
      d.stopScan();
      await d.connect(dev.id);
      // saiu da tela enquanto conectava: não ficar segurando a pulseira
      if (!aliveRef.current) { await d.disconnect(); return false; }
      setPaired(dev);
      const k = await myBandKeys();
      if (k) await AsyncStorage.setItem(k.paired, JSON.stringify(dev));
      void background?.sync();
      setStatus('connected');
      setBattery((await d.battery()).level);
      return true;
    } catch {
      setStatus('idle');
      setError("Couldn't connect. Wake the band, keep it close and try again.");
      return false;
    }
  }, [getDriver]);

  const sync = useCallback(async () => {
    const d = driverRef.current;
    if (!d || busyRef.current) return;
    busyRef.current = true; setBusy('sync'); setError(null);
    try {
      const b = (await d.battery()).level;
      setBattery(b);
      const k = await myBandKeys();
      // passos e FC dos últimos dias vão para a Saúde (cards, gráfico do dia, 24 horas)
      const day = pickDay(k ? (await pullBandSeries(d, k)).steps : await d.syncSteps(3), todayIso());
      const next: LastSync = { at: Date.now(), steps: day?.steps ?? 0, distanceM: day?.distanceM ?? 0, battery: b };
      setLast(next);
      if (k) await AsyncStorage.setItem(k.sync, JSON.stringify(next));
      await syncStress(); // guarda o estresse de hoje enquanto está conectado
    } catch {
      setError("Couldn't connect. Wake the band, keep it close and try again.");
    }
    busyRef.current = false; setBusy(null);
  }, []);

  const measureBp = useCallback(async () => {
    const d = driverRef.current;
    if (!d || busyRef.current) return;
    busyRef.current = true; setBusy('bp'); setError(null);
    try {
      const r = await d.measureBloodPressure();
      if (r) {
        const next = await appendReading({ ...r, at: Date.now() });
        readingsRef.current = next;
        setReadings(next);
      } else setError("Couldn't get a reading. Check the fit and try again.");
    } catch {
      setError('The band disconnected.');
    }
    busyRef.current = false; setBusy(null);
  }, []);

  /** Medir tudo: pressão (com a FC) e oxigenação, ~1 min. A pressão entra no histórico; FC e oxigenação nos gráficos. */
  const measureEverything = useCallback(async () => {
    const d = driverRef.current;
    if (!d || busyRef.current) return;
    busyRef.current = true; setBusy('all'); setError(null); setAll(null);
    try {
      const r = await measureAll(d);
      const at = Date.now();
      if (isEmptyReadings(r)) setError("Couldn't get a reading. Check the fit and try again.");
      else {
        setAll({ ...r, at });
        if (r.bloodPressure) {
          const next = await appendReading({ ...r.bloodPressure, at });
          readingsRef.current = next;
          setReadings(next);
        }
        await appendVitals({ at, heartRate: r.heartRate, spo2: r.spo2 });
      }
    } catch {
      setError('The band disconnected.');
    }
    busyRef.current = false; setBusy(null);
  }, []);

  /** Histórico e última tentativa em segundo plano (a tarefa escreve enquanto a tela não está olhando). */
  const reload = useCallback(async () => {
    const history = await readHistory();
    readingsRef.current = history;
    setReadings(history);
    const k = await myBandKeys();
    const run = k ? await AsyncStorage.getItem(k.backgroundRun) : null;
    setBgRun(run ? JSON.parse(run) : null);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void reload(); });
    return () => sub.remove();
  }, [reload]);

  // Ao abrir a tela com uma pulseira já pareada: reconecta, sincroniza e mede a pressão sozinho.
  useEffect(() => {
    aliveRef.current = true;
    setBandScreenOpen(true);
    (async () => {
      const keys = await myBandKeys();
      const [p, l] = keys ? await Promise.all([keys.paired, keys.sync].map((k) => AsyncStorage.getItem(k))) : [null, null];
      if (l) setLast(JSON.parse(l));
      await reload();
      if (background) setBgOn(await background.enabled());
      if (!p) return;
      const dev: Paired = JSON.parse(p);
      setPaired(dev);
      if (!bleAvailable() || !aliveRef.current) return;
      if (!(await ensureBlePermissions())) { setError('Bluetooth permission is needed to find and connect to the band. Allow it in Settings.'); setNeedsSettings(true); return; }
      if (!(await connect(dev))) return;
      await sync();
      if (aliveRef.current && shouldAutoMeasure(readingsRef.current, Date.now())) await measureBp();
    })().catch(() => {});
    return () => {
      aliveRef.current = false;
      setBandScreenOpen(false);
      offRef.current?.();
      void driverRef.current?.disconnect();
      driverRef.current = null;
    };
  }, [connect, sync, measureBp, reload, background]);

  const search = async () => {
    setError(null); setNeedsSettings(false);
    const d = getDriver();
    if (!d) return;
    if (!(await ensureBlePermissions())) { setError('Bluetooth permission is needed to find and connect to the band. Allow it in Settings.'); setNeedsSettings(true); return; }
    setFound([]); setSearched(false); setStatus('searching');
    try {
      await d.scan((dev) => setFound((f) => (f.some((x) => x.id === dev.id) ? f : [...f, dev])), { timeoutMs: 12000 });
    } catch (e) {
      setError((e as Error).message);
    }
    setSearched(true);
    setStatus((s) => (s === 'searching' ? 'idle' : s));
  };

  // Outro app segurando a pulseira: ela some da busca, mas o Android conecta pelo endereço.
  const connectByAddress = async () => {
    const id = normalizeAddress(address);
    if (!id) return;
    setError(null); setNeedsSettings(false);
    if (!(await ensureBlePermissions())) { setError('Bluetooth permission is needed to find and connect to the band. Allow it in Settings.'); setNeedsSettings(true); return; }
    const [a, b] = id.split(':').slice(-2);
    if (await connect({ id, name: `H59_${a}${b}` })) { await sync(); await measureBp(); }
  };

  const measure = async () => {
    const d = driverRef.current;
    if (!d || busyRef.current) return;
    busyRef.current = true; setBusy('hr'); setError(null); setHr(null);
    try {
      const bpm = await d.measureHeartRate();
      if (bpm) setHr(bpm); else setError("Couldn't get a reading. Check the fit and try again.");
    } catch {
      setError('The band disconnected.');
    }
    busyRef.current = false; setBusy(null);
  };

  const forget = async () => {
    await driverRef.current?.disconnect();
    const k = await myBandKeys();
    if (k) await AsyncStorage.multiRemove([k.paired, k.sync, k.oldBp, k.history, k.backgroundRun, k.stress, vitalsKey(k), seriesKey(k)]);
    await background?.sync();
    setBgRun(null);
    readingsRef.current = [];
    setPaired(null); setLast(null); setBattery(null); setHr(null); setReadings([]); setStatus('idle');
  };

  const bp = readings[0] ?? null;
  // exigência das lojas: aviso junto de onde a pressão aparece
  const bpNotice = <PlainText style={{ color: colors.muted, fontSize: 13, marginTop: 8 }}>{withApp('Blood pressure from the band is only an estimate. Reps is not a medical device and does not diagnose or treat. Talk to a doctor, and do not change any medication because of these readings.')}</PlainText>;
  const when = (at: number) => new Date(at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const km = last ? (last.distanceM / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null;

  return (
    <Screen>
      <Header title={tr('Fitness band')} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!supported && (
          <Card tone="warn">
            <Text style={{ fontWeight: '700', color: colors.text }}>Needs the latest app version</Text>
            <Text style={{ color: colors.muted, marginTop: 4 }}>Bluetooth for the band only works in the full app (a development or store build), not in Expo Go or on the web.</Text>
          </Card>
        )}

        {paired && (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="watch-outline" size={24} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <PlainText style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{paired.name}</PlainText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: status === 'connected' ? colors.success : colors.faint }} />
                  <Text style={{ color: colors.muted }}>{status === 'connected' ? 'Connected' : status === 'connecting' ? 'Connecting…' : 'Not connected'}</Text>
                </View>
              </View>
              {battery != null && status === 'connected' && (
                <View style={{ alignItems: 'flex-end' }}>
                  <PlainText style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{battery}%</PlainText>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>Battery</Text>
                </View>
              )}
            </View>

            {status === 'connected' ? (
              <View style={{ gap: 8, marginTop: 14 }}>
                <Btn title={tr('Sync')} icon="sync-outline" onPress={sync} loading={busy === 'sync'} disabled={busy !== null} />
                <Btn title={tr('Measure all')} icon="scan-circle-outline" variant="secondary" onPress={measureEverything} loading={busy === 'all'} disabled={busy !== null} />
                {busy === 'all' && <Text style={{ color: colors.muted, textAlign: 'center' }}>Measuring heart rate, oxygen and blood pressure… about 1 minute. Stay still, with the band snug on your wrist and your arm at heart level.</Text>}
                {all != null && (
                  <View style={{ paddingVertical: 4 }}>
                    <View style={{ flexDirection: 'row' }}>
                      <Reading value={all.heartRate != null ? String(all.heartRate) : '—'} unit="bpm" color={MC.heart} />
                      <Reading value={all.spo2 != null ? `${all.spo2}%` : '—'} unit={tr('oxygen')} color={MC.spo2} />
                      <Reading value={all.bloodPressure ? `${all.bloodPressure.systolic}/${all.bloodPressure.diastolic}` : '—'} unit="mmHg" color={colors.text} />
                    </View>
                    <PlainText style={{ color: colors.muted, textAlign: 'center', marginTop: 6 }}>{`${tr('Today')}, ${new Date(all.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}`}</PlainText>
                  </View>
                )}
                <Btn title={tr('Measure heart rate')} icon="heart-outline" variant="secondary" onPress={measure} loading={busy === 'hr'} disabled={busy !== null} />
                {busy === 'hr' && <Text style={{ color: colors.muted, textAlign: 'center' }}>Measuring… keep the band snug on your wrist</Text>}
                {hr != null && (
                  <View style={{ alignItems: 'center', paddingVertical: 4 }}>
                    <PlainText style={{ fontSize: 34, fontWeight: '800', color: colors.danger }}>{hr}</PlainText>
                    <Text style={{ color: colors.muted }}>bpm</Text>
                  </View>
                )}
                <Btn title={tr('Measure blood pressure')} icon="pulse-outline" variant="secondary" onPress={measureBp} loading={busy === 'bp'} disabled={busy !== null} />
                {busy === 'bp' && <Text style={{ color: colors.muted, textAlign: 'center' }}>Measuring blood pressure… about 30 seconds. Stay still, with the band snug on your wrist and your arm at heart level.</Text>}
                {bp != null && (
                  <View style={{ alignItems: 'center', paddingVertical: 4 }}>
                    <PlainText style={{ fontSize: 34, fontWeight: '800', color: colors.text }}>{bp.systolic}/{bp.diastolic}</PlainText>
                    <Text style={{ color: colors.muted }}>mmHg{bp.heartRate ? ` · ${bp.heartRate} bpm` : ''} · {when(bp.at)}</Text>
                  </View>
                )}
                {bpNotice}
                <Btn title={tr('Disconnect')} variant="ghost" onPress={async () => { await driverRef.current?.disconnect(); setStatus('idle'); }} disabled={busy !== null} />
              </View>
            ) : (
              <View style={{ gap: 8, marginTop: 14 }}>
                <Btn title={tr('Connect')} onPress={() => connect(paired)} loading={status === 'connecting'} disabled={!supported || status === 'connecting'} />
                <Btn title={tr('Forget band')} variant="ghost" onPress={forget} />
              </View>
            )}
          </Card>
        )}

        {paired && (
          <Card>
            <View style={{ flexDirection: 'row' }}>
              <Metric label="Steps" value={last ? String(last.steps) : '—'} color={colors.success} />
              <Metric label="Distance" value={km ? `${km} km` : '—'} color={colors.warn} />
            </View>
            <PlainText style={{ color: colors.faint, fontSize: 12, marginTop: 10 }}>
              {`${tr('Last sync')}: ${last ? new Date(last.at).toLocaleString() : tr('Never')}`}
            </PlainText>
          </Card>
        )}

        {paired && Platform.OS === 'android' && background && (
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Text style={{ flex: 1, fontWeight: '700', color: colors.text, fontSize: 16 }}>Measure with the app closed</Text>
              <Switch
                value={backgroundAvailable && bgOn} disabled={!backgroundAvailable}
                onValueChange={(v) => { setBgOn(v); void background.setEnabled(v).then((ok) => { if (!ok) setError("Your phone didn't allow background measurement. Check the battery settings for Reps."); }); }}
                trackColor={{ true: colors.primary }}
              />
            </View>
            <Text style={{ color: colors.muted, marginTop: 6 }}>{backgroundAvailable ? 'About every hour. Android may delay it to save battery. Keep the band on and near the phone.' : 'Needs the latest app version'}</Text>
            {backgroundAvailable && (
              <PlainText style={{ color: colors.faint, fontSize: 12, marginTop: 8 }}>
                {`${tr('Last time with the app closed')}: ${bgRun ? `${when(bgRun.at)} · ${tr(bgRun.outcome === 'measured' ? 'measured' : bgRun.outcome === 'no-reading' ? 'no reading' : 'band out of reach')}` : tr('Never')}`}
              </PlainText>
            )}
          </Card>
        )}

        {paired && readings.length > 0 && (
          <Card>
            <Text style={{ fontWeight: '700', color: colors.text, fontSize: 16 }}>Blood pressure history</Text>
            {readings.slice(0, 10).map((r) => (
              <View key={r.at} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 10 }}>
                <PlainText style={{ color: colors.muted }}>{when(r.at)}</PlainText>
                <PlainText style={{ color: colors.text, fontWeight: '700' }}>{r.systolic}/{r.diastolic}{r.heartRate ? ` · ${r.heartRate} bpm` : ''}</PlainText>
              </View>
            ))}
            <Text style={{ color: colors.faint, fontSize: 12, marginTop: 10 }}>Measured by itself when you open this screen, at most every 10 minutes.</Text>
            {status !== 'connected' && bpNotice}
          </Card>
        )}

        {!paired && (
          <Card>
            <Text style={{ fontWeight: '700', color: colors.text, fontSize: 16 }}>Your band</Text>
            <Text style={{ color: colors.muted, marginTop: 4 }}>You can keep other band apps, like QWatch PRO or Gadgetbridge, connected.</Text>
            <View style={{ marginTop: 12, gap: 8 }}>
              <Btn testID="band-search" title={tr(status === 'searching' ? 'Searching…' : 'Search for band')} icon="bluetooth-outline" onPress={search} loading={status === 'searching'} disabled={!supported || status === 'searching' || status === 'connecting'} />
              {found.map((d) => (
                <Btn key={d.id} title={`${tr('Connect')} · ${d.name}`} variant="secondary" onPress={() => connect({ id: d.id, name: d.name })} loading={status === 'connecting'} />
              ))}
              {searched && found.length === 0 && <Text style={{ color: colors.muted }}>No band found yet. Wake it up by tapping the screen and keep it close.</Text>}
              {status === 'searching' && <ActivityIndicator color={colors.primary} />}
              {searched && found.length === 0 && Platform.OS === 'android' && (
                <View style={{ gap: 8, marginTop: 8 }}>
                  <Text style={{ color: colors.muted }}>A band that another app is using does not show up in the search. Connect by its address, shown in QWatch PRO (Device tab) or in Gadgetbridge.</Text>
                  {/* campo e botão na mesma linha: o teclado não cobre o botão */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TextInput
                      testID="band-address"
                      value={address} onChangeText={setAddress} onSubmitEditing={connectByAddress} returnKeyType="go"
                      placeholder="AA:BB:CC:DD:EE:FF" placeholderTextColor={colors.faint} autoCapitalize="characters" autoCorrect={false}
                      style={{ flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 12, color: colors.text, fontSize: 16 }}
                    />
                    <Btn title={tr('Connect')} onPress={connectByAddress} loading={status === 'connecting'} disabled={!normalizeAddress(address) || status === 'connecting'} />
                  </View>
                </View>
              )}
            </View>
          </Card>
        )}

        {error && (
          <Card tone="danger">
            <PlainText style={{ color: colors.danger }}>{withApp(error)}</PlainText>
            {needsSettings && <Btn title={tr('Open settings')} variant="ghost" onPress={() => Linking.openSettings()} />}
          </Card>
        )}

        <Text style={{ color: colors.faint, fontSize: 12, textAlign: 'center' }}>Not tested on every band model yet. Not a medical device.</Text>
      </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Card({ children, tone }: { children: React.ReactNode; tone?: 'warn' | 'danger' }) {
  const bg = tone === 'warn' ? colors.warnSoft : tone === 'danger' ? (colors.dangerSoft ?? colors.warnSoft) : colors.bg;
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.lg + 4, borderWidth: tone ? 0 : 1, borderColor: colors.border, padding: 16 }}>
      {children}
    </View>
  );
}

/** Um dos três números do "Medir tudo": grande, centrado, unidade embaixo (mesmo estilo do número da FC acima). */
function Reading({ value, unit, color }: { value: string; unit: string; color: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <PlainText style={{ fontSize: 28, fontWeight: '800', color }} numberOfLines={1} adjustsFontSizeToFit>{value}</PlainText>
      <PlainText style={{ color: colors.muted }}>{unit}</PlainText>
    </View>
  );
}

function Metric({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ color: colors.muted }}>{label}</Text>
      <PlainText style={{ fontSize: 26, fontWeight: '800', color, marginTop: 2 }}>{value}</PlainText>
      <Text style={{ color: colors.faint, fontSize: 12 }}>Today</Text>
    </View>
  );
}
