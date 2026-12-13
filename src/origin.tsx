/**
 * De onde veio cada dado e quando (Rod, 2026-12-12: "como tenho certeza das informações?") e o botão "Sync now" com resposta
 * visível (antes não mostrava nada: parecia que não fazia nada quando o app do aparelho ainda não tinha mandado dado novo).
 */
import { useState } from 'react';
import { View } from 'react-native';
import { healthSnapshot, PROVIDER_NAME, sync, type HealthSource, type HealthView } from './health';
import { Btn, colors, locale, PlainText, tr } from './host';

const when = (ms: number) => new Date(ms).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
const label = (s: HealthSource) => `${s.name}${s.device ? ` · ${s.device}` : ''}`;
/** Horário do dado mais novo da origem (do tipo pedido, se houver hora exata dele). */
const newestOf = (s: HealthSource, kind?: string) => (kind ? s.lastBy?.[kind] : undefined) ?? s.lastMs;

/** Linha "Fonte" no detalhe de uma métrica: app/aparelho que mandou, hora do dado mais novo e hora da última leitura. */
export function SourceLine({ h, kind, own, text }: { h: HealthView; kind?: string; /** dado anotado no próprio app (ex.: água) */ own?: boolean; /** origem já conhecida (ex.: estresse da pulseira) */ text?: string }) {
  const muted = { fontSize: 12, lineHeight: 17, color: colors.muted } as const;
  if (h.isSample) return <PlainText testID="metric-source" style={muted}>{tr('Source')}: {tr('sample data, not yours')}</PlainText>;
  if (text) return <PlainText testID="metric-source" style={muted}>{tr('Source')}: {text}</PlainText>;
  if (own) return <PlainText testID="metric-source" style={muted}>{tr('Source')}: {tr('logged by you in this app')}</PlainText>;
  const srcs = kind ? (h.sources ?? []).filter((s) => s.kinds.includes(kind)) : [];
  return (
    <View testID="metric-source" style={{ gap: 2, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 }}>
      {srcs.length ? srcs.map((s) => (
        <PlainText key={s.id} style={muted}>
          {tr('Source')}: <PlainText style={{ fontWeight: '700', color: colors.text }}>{label(s)}</PlainText>
          {s.lastBy?.[kind!] ? ` · ${tr('newest reading')} ${when(s.lastBy[kind!])}` : ''}
        </PlainText>
      )) : <PlainText style={muted}>{tr('Source')}: {PROVIDER_NAME}</PlainText>}
      {!!h.syncedAt && <PlainText style={muted}>{tr('Read from')} {PROVIDER_NAME}: {when(h.syncedAt)}</PlainText>}
    </View>
  );
}

type SyncMsg = { text: string; tone: 'ok' | 'warn' };

/** "Sync now" que mostra o que aconteceu: girando enquanto lê e, no fim, se chegou dado novo ou não (e de quando é o mais novo). */
export function SyncNow({ variant, icon, testID = 'health-sync' }: { variant?: string; icon?: string; testID?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<SyncMsg | null>(null);
  const onPress = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    const before = healthSnapshot();
    const newestBefore = Math.max(0, ...(before.sources ?? []).map((s) => newestOf(s)));
    try { await sync(); } catch { /* o resultado abaixo diz que não deu */ }
    const after = healthSnapshot();
    const top = [...(after.sources ?? [])].sort((a, b) => newestOf(b) - newestOf(a))[0];
    const newestAfter = top ? newestOf(top) : 0;
    const ran = after.attemptAt != null && after.attemptAt !== before.attemptAt;
    const clean = after.syncedAt != null && after.syncedAt !== before.syncedAt;
    const at = clock(Date.now());
    if (!ran && !clean) setMsg({ tone: 'warn', text: `${tr("Couldn't read your health data.")} ${tr('Check the permissions and try again.')}` });
    else if (top && newestAfter > newestBefore) setMsg({ tone: 'ok', text: `${tr('Synced at')} ${at}. ${tr('New data up to')} ${when(newestAfter)} (${label(top)}).` });
    else if (top) setMsg({ tone: 'warn', text: `${tr('Synced at')} ${at}. ${tr('Nothing new arrived: the newest data is from')} ${when(newestAfter)} (${label(top)}). ${tr("Open your device's app, sync it, then tap Sync now again.")}` });
    else setMsg({ tone: 'warn', text: `${tr('Synced at')} ${at}. ${tr("No device has sent data yet. Open your device's app, sync it, then tap Sync now again.")}` });
    if (ran && !clean) setMsg((m) => m && { tone: 'warn', text: `${m.text} ${tr('Some data could not be read.')}` });
    setBusy(false);
  };
  return (
    <View style={{ gap: 6 }}>
      <Btn title="Sync now" variant={variant} icon={icon} loading={busy} onPress={onPress} testID={testID} />
      {busy && <PlainText style={{ fontSize: 13, textAlign: 'center', color: colors.muted }}>{tr('Reading')} {PROVIDER_NAME}…</PlainText>}
      {msg && <PlainText testID={`${testID}-result`} style={{ fontSize: 13, lineHeight: 18, color: msg.tone === 'ok' ? colors.success : colors.warn, textAlign: 'center' }}>{msg.text}</PlainText>}
    </View>
  );
}
