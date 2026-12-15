/**
 * Adaptador do app anfitrião (Reps, ProteinWay...).
 *
 * O módulo não conhece o tema, os textos nem os componentes do app: o app chama `configureHealth()` UMA vez, antes de
 * qualquer tela de saúde ser carregada, e entrega o que o módulo precisa. Tudo aqui é lido na hora do uso (nada é
 * guardado em constante de módulo), então tema claro/escuro e troca de idioma continuam funcionando.
 */
import React from 'react';
import type { ComponentType } from 'react';
import type { Href } from 'expo-router';
import type { StressDay } from './core/stress';
import { EMPTY_BAND, type BandSeries } from './core/band';

export type Units = { weight: 'kg' | 'lbs'; distance: 'km' | 'mi'; body: 'cm' | 'in' };

export const DEFAULT_ROUTES = {
  /** Tela de conexão (engrenagem da Saúde), que o app monta com `HealthIntegrations`. */
  integrations: '/settings/integrations',
  /** Registrar medidas do corpo (atalho da tela Corpo). */
  measures: '/profile/measures',
  /** Editar perfil (pedir o ano de nascimento para as zonas de frequência cardíaca). */
  editProfile: '/profile/edit',
  /** Tela da pulseira do app (Reps: '/health/band'). Vazio = o app não tem pulseira própria. */
  band: '',
};

export type HealthUi = {
  Text: ComponentType<any>; PlainText: ComponentType<any>;
  Screen: ComponentType<any>; Header: ComponentType<any>; Btn: ComponentType<any>; Empty: ComponentType<any>;
  IconButton: ComponentType<any>; Sheet: ComponentType<any>; TextLink: ComponentType<any>;
  BarChart: ComponentType<any>; Dialog: ComponentType<any>; Section: ComponentType<any>; Toggle: ComponentType<any>;
  DateScroller: ComponentType<any>; DayHeader: ComponentType<any>;
};

export type HealthHost = {
  /** Chave do AsyncStorage onde os dados de saúde ficam no aparelho (Reps usa 'reps:health:v1'). */
  storageKey?: string;
  /**
   * Nome do app nos textos ("Reps reads sleep..." vira "ProteinWay reads sleep..."). Os textos-base em inglês dizem
   * "Reps" e `withApp` troca pelo nome daqui. Sem nome: "this app" (traduzido pelo `tr` do app).
   */
  appName?: string;
  /** Paleta do app (objeto mutável: pode trocar de claro para escuro) e raios de borda. */
  colors: Record<string, any>;
  radius: Record<string, number>;
  tr: (text: string) => string;
  locale: () => string;
  routes?: Partial<typeof DEFAULT_ROUTES>;
  /** Perfil do usuário: unidades e ano de nascimento (zonas de FC = 220 - idade). */
  useProfile: () => { profile: { units: Units; birthYear?: number | null } };
  toDisplayDist: (meters: number, units: Units) => number;
  toDisplayWeight: (kg: number, units: Units) => number;
  weekdayShort: (d: Date) => string;
  ui: HealthUi;
  /** Medições de pressão arterial guardadas pelo app (pulseira); sem isso o widget mostra "sem dado". */
  readBloodPressure?: () => Promise<BpReading[]>;
  /**
   * Mede a pressão AGORA na pulseira do app (Reps: H59 por Bluetooth). Sem isso o detalhe da Pressão não mostra o botão.
   * Devolve a medição (já guardada pelo app) ou o motivo de não ter medido.
   */
  measureBloodPressure?: () => Promise<{ reading?: BpReading; error?: 'no-band' | 'bluetooth' | 'busy' | 'no-reading' | 'failed' }>;
  /** Medir a frequência cardíaca agora na pulseira do app (~15 s). */
  measureHeartRate?: () => Promise<{ bpm?: number; at?: number; error?: 'no-band' | 'bluetooth' | 'busy' | 'no-reading' | 'failed' }>;
  /** FC e oxigenação medidas pela pulseira do app ("Medir tudo"); entram nos gráficos junto com as do Apple Saúde / Health Connect. */
  readBandVitals?: () => Promise<BandVitals[]>;
  /** Histórico guardado da pulseira do app: FC de 5 em 5 min e passos de 15 em 15 min. */
  readBandSeries?: () => Promise<BandSeries>;
  /** Lê FC e passos na pulseira pareada e guarda; sem pulseira devolve o guardado; null = não deu. */
  syncBandSeries?: () => Promise<BandSeries | null>;
  /** Pulseira pareada (para a linha "Pulseira H59 conectada · 62%" do Medir agora). Não deve conectar só para responder. */
  bandInfo?: () => Promise<{ name: string; connected: boolean; battery?: number } | null>;
  /** O app declarou READ_BLOOD_PRESSURE (Android) / pressão no HealthKit: o módulo pede e lê a pressão do Apple Saúde / Health Connect. */
  readsBloodPressure?: boolean;
  /**
   * Dados de exemplo (30 dias fictícios) para TESTE das telas. Só em desenvolvimento (ex.: `__DEV__`); padrão: desligado.
   * Rod, 14/12: o cliente final nunca vê dado de exemplo; sem dispositivo, a Saúde abre na tela que pede para conectar.
   */
  sampleData?: boolean;
  /** Estresse por dia guardado pelo app (48 leituras de 30 min, da pulseira) e a releitura na pulseira (null = não deu). */
  readStress?: () => Promise<StressDay[]>;
  syncStress?: () => Promise<StressDay[] | null>;
  /**
   * O app grava treinos no Apple Saúde / Health Connect (chama `saveWorkout`)? Com `false` o módulo não pede a permissão
   * de gravar treino e esconde a opção "Save workouts to…". Padrão: true.
   */
  writesWorkouts?: boolean;
  /** Treinos salvos no app (séries de trabalho por sessão), para a carga de treino. Sem isso a carga fica sem dado. */
  useWorkouts?: () => import('./core/load').Session[];
  /**
   * Avisa quando o painel da Saúde entra (true) e sai (false) do modo "Edit dashboard". O app usa para esconder a
   * própria barra de abas enquanto edita (Cancel e Done ficam no topo; nada de botões embaixo).
   */
  onDashboardEditing?: (editing: boolean) => void;
};
/** `source` = quem mediu (app de origem no Health Connect); sem ela, a medição veio do próprio app (pulseira). */
export type BpReading = { systolic: number; diastolic: number; at: number; source?: string };

let H: HealthHost | null = null;
export function setHost(h: HealthHost) { H = h; }
export function host(): HealthHost {
  if (!H) throw new Error('rods-health: chame configureHealth() antes de usar as telas de saúde.');
  return H;
}

/** Objeto que sempre devolve o valor ATUAL do app (paleta que muda de tema, etc.). */
function live<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get: (_, k) => (get() as any)[k],
    has: (_, k) => k in get(),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_, k) => { const d = Reflect.getOwnPropertyDescriptor(get(), k); return d ? { ...d, configurable: true } : undefined; },
  });
}

/** Fundo escuro? (pela luminância do `bg` do app; o módulo não recebe o tema). */
const isDarkBg = (hex?: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
};
/** Aviso médio da Saúde em laranja nos dois apps (Rod, 11/12/2026, escolhido no ProteinWay: o amarelo se confunde com caloria e o terra ficava feio). */
const WARN = { light: { warn: '#F26B1D', warnSoft: '#FFF0E6' }, dark: { warn: '#FF8A3D', warnSoft: '#3A2214' } };
export const colors: any = live(() => { const c = host().colors; return { ...c, ...WARN[isDarkBg(c.bg) ? 'dark' : 'light'] }; });
export const radius: any = live(() => host().radius);
/** Tipadas como Href: em app com rotas tipadas (typedRoutes) um texto solto não passa no tsc. */
export const routes: Record<keyof typeof DEFAULT_ROUTES, Href> = live(() => ({ ...DEFAULT_ROUTES, ...(host().routes ?? {}) }) as Record<keyof typeof DEFAULT_ROUTES, Href>);

export const tr = (text: string) => host().tr(text);
export const appName = () => host().appName || tr('this app');
/** Traduz um texto-base que cita "Reps" e põe o nome do app anfitrião (maiúscula no começo da frase). */
export const withApp = (text: string) =>
  tr(text).replace(/(^|[.!?]\s+)?\bReps\b/g, (_, start?: string) => {
    const n = appName();
    return start != null ? start + n.charAt(0).toUpperCase() + n.slice(1) : n;
  });
const NO_SESSIONS: import('./core/load').Session[] = [];
/** Treinos do app (hook: o host ou sempre tem ou nunca tem a função, então a ordem dos hooks não muda). */
export const useTrainingSessions = () => host().useWorkouts?.() ?? NO_SESSIONS;
export const locale = () => host().locale();
export const toDisplayDist = (m: number, u: Units) => host().toDisplayDist(m, u);
export const toDisplayWeight = (kg: number, u: Units) => host().toDisplayWeight(kg, u);
export const weekdayShort = (d: Date) => host().weekdayShort(d);
export const useHealthProfile = () => host().useProfile();
export const notifyDashboardEditing = (editing: boolean) => { try { H?.onDashboardEditing?.(editing); } catch { /* o app não pode derrubar a tela */ } };
export const readBloodPressure = (): Promise<BpReading[]> => (H?.readBloodPressure ? H.readBloodPressure().catch(() => []) : Promise.resolve([]));
export const canMeasureBp = () => !!H?.measureBloodPressure;
export type BpMeasureResult = { reading?: BpReading; error?: 'no-band' | 'bluetooth' | 'busy' | 'no-reading' | 'failed' };
export const measureBloodPressure = (): Promise<BpMeasureResult> => (H?.measureBloodPressure ? H.measureBloodPressure().catch((): BpMeasureResult => ({ error: 'failed' })) : Promise.resolve({ error: 'no-band' }));
export const bandRoute = () => host().routes?.band || null;
export type MeasureError = 'no-band' | 'bluetooth' | 'busy' | 'no-reading' | 'failed';
export type HrMeasureResult = { bpm?: number; at?: number; error?: MeasureError };
export const canMeasureHr = () => !!H?.measureHeartRate;
export const measureHeartRate = (): Promise<HrMeasureResult> => (H?.measureHeartRate ? H.measureHeartRate().catch((): HrMeasureResult => ({ error: 'failed' })) : Promise.resolve({ error: 'no-band' }));
export type BandVitals = { at: number; heartRate: number | null; spo2: number | null };
export const readBandVitals = (): Promise<BandVitals[]> => (H?.readBandVitals ? H.readBandVitals().catch(() => []) : Promise.resolve([]));
export const readBandSeries = (): Promise<BandSeries> => (H?.readBandSeries ? H.readBandSeries().catch(() => EMPTY_BAND) : Promise.resolve(EMPTY_BAND));
export const syncBandSeries = (): Promise<BandSeries | null> => (H?.syncBandSeries ? H.syncBandSeries().catch(() => null) : Promise.resolve(null));
export const bandInfo = () => (H?.bandInfo ? H.bandInfo().catch(() => null) : Promise.resolve(null));
/** O app tem pulseira por Bluetooth (ponte ligada e tela própria): mostra o caminho até ela. */
/** O app lê o histórico da pulseira pelo módulo? (o Reps tem pulseira própria e não lê: lá não há o que "falhar") */
export const canSyncBand = () => !!H?.syncBandSeries;
export const hasBand = () => !!H?.bandInfo && !!H?.routes?.band;

export const readStress = (): Promise<StressDay[]> => (H?.readStress ? H.readStress().catch(() => []) : Promise.resolve([]));
/** O app anfitrião sabe ler estresse de um aparelho (o ProteinWay não: fica a tela antiga). */
export const hasStress = () => !!H?.syncStress;
export const syncStress = (): Promise<StressDay[] | null> => (H?.syncStress ? H.syncStress().catch(() => null) : Promise.resolve(null));

const ui = (k: keyof HealthUi): ComponentType<any> => {
  const C = (props: any) => { const X = host().ui[k]; return <X {...props} />; };
  C.displayName = `Health.${k}`;
  return C;
};
export const Text = ui('Text');
export const PlainText = ui('PlainText');
export const Screen = ui('Screen');
export const Header = ui('Header');
export const Btn = ui('Btn');
export const Empty = ui('Empty');
export const IconButton = ui('IconButton');
export const Sheet = ui('Sheet');
export const TextLink = ui('TextLink');
export const BarChart = ui('BarChart');
export const Dialog = ui('Dialog');
export const Section = ui('Section');
export const Toggle = ui('Toggle');
export const DateScroller = ui('DateScroller');
export const DayHeader = ui('DayHeader');
