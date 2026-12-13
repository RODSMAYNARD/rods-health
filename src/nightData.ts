/** FC e SpO2 reais da noite (deitar → acordar), ou de exemplo quando os dados são de exemplo. */
import { useEffect, useState } from 'react';
import { downsample, eachPoint, summarizeWorkoutHr } from './core/hr';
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

/** Batimentos do dia escolhido (00 a 24 h; hoje só até agora), para o gráfico do dia da Frequência cardíaca em qualquer dia,
 * não só hoje. undefined = carregando; null = sem leituras. */
export function useDayHr(day: string, isSample: boolean): { t: number; v: number }[] | null | undefined {
  const [state, setState] = useState<{ key: string; data: { t: number; v: number }[] | null }>();
  const key = `${day}-${isSample}`;
  useEffect(() => {
    let alive = true;
    const done = (data: { t: number; v: number }[] | null) => { if (alive) setState({ key, data: data && data.length > 1 ? data : null }); };
    const a = new Date(`${day}T00:00:00`).getTime(), b = Math.min(Date.now(), a + 864e5 - 1);
    if (b <= a) { done(null); return () => { alive = false; }; }
    if (isSample) done(sampleNight(a, b).hr.map((p) => ({ t: p.t, v: Math.round(p.v + 14 * Math.max(0, Math.sin(((p.t - a) / 864e5) * Math.PI))) })));
    else workoutHeartRate(a, b).then((r) => done(r ? r.points.map((p) => ({ t: p.t, v: p.bpm })) : null)).catch(() => done(null));
    return () => { alive = false; };
  }, [day, isSample, key]);
  return state?.key === key ? state.data : undefined;
}

/** Tudo o que o card 24 horas sobrepõe numa janela [a, b]: FC, oxigenação e passos por hora. undefined = carregando. */
export type WindowSignals = { hr: { t: number; bpm: number }[]; spo2: { t: number; v: number }[]; steps: { t: number; v: number }[] };
export function useWindowSignals(a: number, b: number, isSample: boolean, sampleSteps?: (day: string) => number | undefined): WindowSignals | undefined {
  const [state, setState] = useState<{ key: string; data: WindowSignals }>();
  const key = `${a}-${b}-${isSample}`;
  useEffect(() => {
    let alive = true;
    const done = (data: WindowSignals) => { if (alive) setState({ key, data }); };
    // dias (meia-noite local) que a janela toca: os passos vêm por hora de cada dia
    const days: string[] = [];
    for (let t = new Date(a).setHours(0, 0, 0, 0); t < b; t = new Date(t + 36 * 3600e3).setHours(0, 0, 0, 0)) {
      const d = new Date(t);
      days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    }
    const hoursOf = (day: string, vals: number[] | null) => (vals ?? []).map((v, h) => ({ t: new Date(`${day}T00:00:00`).getTime() + h * 3600e3, v }))
      .filter((p) => p.t + 3600e3 > a && p.t < b);
    if (isSample) {
      const s = sampleNight(a, b);
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      done({
        hr: s.hr.map((p) => ({ t: p.t, bpm: Math.round(p.v + 14 * Math.max(0, Math.sin(((p.t - new Date(p.t).setHours(0, 0, 0, 0)) / 864e5) * Math.PI))) })),
        spo2: s.spo2,
        steps: days.flatMap((d) => { const tot = sampleSteps?.(d); return tot ? hoursOf(d, sampleHourly(tot, d === today ? now.getHours() : 23)) : []; }),
      });
    } else {
      Promise.all([workoutHeartRate(a, b), intervalSpo2(a, b), Promise.all(days.map((d) => hourlyOf('steps', d).catch(() => null)))])
        .then(([hr, spo2, steps]) => done({ hr: hr ? downsample(eachPoint(hr.points), 5) : [], spo2: spo2?.points ?? [], steps: days.flatMap((d, i) => hoursOf(d, steps[i])) }))
        .catch(() => done({ hr: [], spo2: [], steps: [] }));
    }
    return () => { alive = false; };
  }, [a, b, isSample, key]);
  return state?.key === key ? state.data : undefined;
}
