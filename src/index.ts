import { setReadsBloodPressure, setSampleAllowed, setStorageKey, setWritesWorkouts } from './health';
import { setHost, type HealthHost } from './host';

/** Liga o módulo ao app. Chamar uma vez, antes de qualquer tela de saúde carregar (veja o README). */
export function configureHealth(h: HealthHost) {
  setHost(h);
  if (h.storageKey) setStorageKey(h.storageKey);
  setWritesWorkouts(h.writesWorkouts !== false);
  setReadsBloodPressure(!!h.readsBloodPressure);
  setSampleAllowed(h.sampleData === true);
}

export * from './health';
export type { HealthHost, HealthUi, Units } from './host';
export { DEFAULT_ROUTES } from './host';
