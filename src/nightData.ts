/** FC e SpO2 reais da noite (deitar → acordar), ou de exemplo quando os dados são de exemplo. */
import { useEffect, useState } from 'react';
import { summarizeWorkoutHr } from './core/hr';
import { nightHr, sampleHourly, sampleNight, type HourlyKind, summarizeHrv, summarizeResp, summarizeSpo2, type Series } from './core/night';
import { hourlyOf, intervalHrv, intervalResp, intervalSpo2, workoutHeartRate } from './health';

export type NightSignals = { hr: Series | null; spo2: Series | null };

/** Lê os sinais do intervalo deitar → acordar. undefined = carregando. */
export function useNightSignals(a: number | undefined, b: number | undefined, isSample: boolean): NightSignals | undefined {
  const [state, setState] = useState<{ key: string; data: NightSignals }>();
  const key = `${a}-${b}-${isSample}`;
  useEffect(() => {
    if (a == null || b == null || b <= a) return;
    let alive = true;
    const done = (data: NightSignals) => { if (alive) setState({ key, data }); };
    if (isSample) {
      const s = sampleNight(a, b);
      const hr = summarizeWorkoutHr(s.hr.map((p) => ({ t: p.t, bpm: p.v })), a, b);
      done({ hr: hr && nightHr(hr, a), spo2: summarizeSpo2(s.spo2, a, b) });
    } else {
      Promise.all([workoutHeartRate(a, b), intervalSpo2(a, b)])
        .then(([hr, spo2]) => done({ hr: hr && nightHr(hr, a), spo2 }))
        .catch(() => done({ hr: null, spo2: null }));
    }
    return () => { alive = false; };
  }, [a, b, isSample, key]);
  return state?.key === key ? state.data : undefined;
}

/** Leituras de VFC da noite (deitar → acordar), ou de exemplo. undefined = carregando; null = sem leituras. */
export function useNightHrv(a: number | undefined, b: number | undefined, isSample: boolean): Series | null | undefined {
  const [state, setState] = useState<{ key: string; data: Series | null }>();
  const key = `${a}-${b}-${isSample}`;
  useEffect(() => {
    if (a == null || b == null || b <= a) return;
    let alive = true;
    const done = (data: Series | null) => { if (alive) setState({ key, data }); };
    if (isSample) done(summarizeHrv(sampleNight(a, b).hrv, a, b));
    else intervalHrv(a, b).then(done).catch(() => done(null));
    return () => { alive = false; };
  }, [a, b, isSample, key]);
  return a == null || b == null ? null : state?.key === key ? state.data : undefined;
}

/** Leituras de respiração da noite (deitar → acordar), ou de exemplo. undefined = carregando; null = sem leituras. */
export function useNightResp(a: number | undefined, b: number | undefined, isSample: boolean): Series | null | undefined {
  const [state, setState] = useState<{ key: string; data: Series | null }>();
  const key = `${a}-${b}-${isSample}`;
  useEffect(() => {
    if (a == null || b == null || b <= a) return;
    let alive = true;
    const done = (data: Series | null) => { if (alive) setState({ key, data }); };
    if (isSample) done(summarizeResp(sampleNight(a, b).resp, a, b));
    else intervalResp(a, b).then(done).catch(() => done(null));
    return () => { alive = false; };
  }, [a, b, isSample, key]);
  return a == null || b == null ? null : state?.key === key ? state.data : undefined;
}

/** Soma por hora de uma métrica de atividade no dia escolhido (ou exemplo a partir do total do dia). undefined = carregando. */
export function useHourly(kind: HourlyKind, day: string, isSample: boolean, dayTotal?: number): number[] | null | undefined {
  const [state, setState] = useState<{ key: string; data: number[] | null }>();
  const key = `${kind}-${day}-${isSample}-${dayTotal}`;
  useEffect(() => {
    let alive = true;
    const done = (data: number[] | null) => { if (alive) setState({ key, data }); };
    if (isSample) { const now = new Date(); const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; done(dayTotal ? sampleHourly(dayTotal, day === today ? now.getHours() : 23) : null); }
    else hourlyOf(kind, day).then(done).catch(() => done(null));
    return () => { alive = false; };
  }, [kind, day, isSample, dayTotal, key]);
  return state?.key === key ? state.data : undefined;
}
