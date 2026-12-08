/** Estresse medido pelo relógio: o que o app guardou e a releitura na pulseira ao abrir. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { sampleStress, type StressDay } from './core/stress';
import { readStress, syncStress } from './host';

let triedAt = 0;
let running: Promise<StressDay[] | null> | null = null;
/** Uma leitura por vez; quem chegar durante ela espera o mesmo resultado. */
function sync() {
  triedAt = Date.now();
  running ??= syncStress().finally(() => { running = null; });
  return running;
}

export function useStress(isSample: boolean) {
  const [real, setReal] = useState<StressDay[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [failed, setFailed] = useState(false);
  const fake = useMemo(() => sampleStress(), []);

  const refresh = useCallback(async () => {
    if (isSample) return; // exemplo nunca conecta na pulseira
    setSyncing(true); setFailed(false);
    const next = await sync();
    if (next) setReal(next); else setFailed(true);
    setSyncing(false);
  }, [isSample]);

  useEffect(() => {
    let on = true;
    (async () => {
      setFailed(false); // falha de um modo não aparece no outro
      if (isSample) return; // exemplo não lê a pulseira
      const stored = await readStress();
      if (on) setReal(stored);
      if (!running && Date.now() - triedAt < 10 * 60000) return;
      const next = await sync();
      if (on && next) setReal(next);
    })();
    return () => { on = false; };
  }, [isSample]);

  // exemplo e dados reais nunca se misturam
  return { days: isSample ? fake : real, syncing, failed, refresh };
}
