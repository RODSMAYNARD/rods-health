/** Tipos do módulo de saúde. Sem dependências: usados pelo núcleo puro (testado em Node) e pela leitura nativa. */
export type Status = 'unsupported' | 'needs-build' | 'not-installed' | 'needs-update' | 'ready';
export type SleepStageName = 'awake' | 'light' | 'deep' | 'rem';
/** Pedaço da noite (hipnograma): início/fim em ms. */
export type SleepSeg = { s: SleepStageName; a: number; b: number };
export type HrPoint = { t: number; bpm: number };

/** Um dia de saúde. Campos ausentes = sem dado (nunca 0 inventado). */
export type DayHealth = {
  date: string; // AAAA-MM-DD (para o sono: dia em que a noite TERMINOU)
  // Sono
  sleepMin?: number; deepMin?: number; remMin?: number; lightMin?: number; awakeMin?: number;
  bedtime?: number; wakeTime?: number; // ms
  stages?: SleepSeg[]; // só nas últimas 7 noites (economiza espaço)
  // Coração
  restingHr?: number; hrv?: number; avgHr?: number; minHr?: number; maxHr?: number;
  // Atividade
  steps?: number; activeKcal?: number; totalKcal?: number; distanceM?: number; floors?: number; exerciseMin?: number;
  // Sinais vitais e corpo
  spo2?: number; respRate?: number; vo2max?: number; weightKg?: number; bodyFatPct?: number;
  // Ainda sem fonte real (balança inteligente, relógio compatível): hoje só os dados de exemplo preenchem
  waterPct?: number; muscleKg?: number; bmi?: number; bmr?: number; bodyEnergy?: number; hydrationL?: number; pai?: number;
};
/** Detalhe do dia de hoje (gráficos ao longo do dia). */
export type Intraday = { date: string; hr: HrPoint[]; stepsByHour: number[] };
/** App/aparelho que gravou dados no Health Connect (a pulseira chega por aqui, via o app dela). */
/** `lastBy` = horário do dado mais novo de cada tipo (Rod, 2026-12-12: "como tenho certeza das informações?"). */
export type HealthSource = { id: string; name: string; device?: string; kinds: string[]; lastMs: number; lastBy?: Record<string, number> };
export type Goals = { steps: number; moveKcal: number; exerciseMin: number; sleepMin: number; floors: number; distanceM: number };
export type WorkoutHr = { avg: number; max: number; min: number; points: HrPoint[] };
/** Layout personalizável da tela Hoje: cartões (ordem e ocultos) e indicadores da grade (ordem e ocultos). Só o que o usuário mexeu; o resto segue o padrão. */
export type HomeLayout = { order: string[]; hidden: string[]; tileOrder: string[]; tileHidden: string[]; /** versão do painel padrão já aplicada (3 = essencial com estresse ao lado do sono, 2026-12-10) */ dashV?: number };
/** Widget do painel: `m` = métrica do catálogo, `v` = variação (1 a 5). */
export type DashItem = { id: string; m: string; v: number };

/** Cada grupo é uma leitura independente da origem (permissão, erro e período próprios). */
export type Group = 'sleep' | 'restingHr' | 'hrv' | 'spo2' | 'respRate' | 'vo2max' | 'weight' | 'bodyFat'
  | 'hrDay' | 'steps' | 'activeKcal' | 'totalKcal' | 'distance' | 'floors' | 'exercise';

/** O que é gravado no aparelho. Campos novos são sempre opcionais (código antigo continua lendo). */
export type Saved = {
  dash?: DashItem[]; connected: boolean; writeWorkouts: boolean; sample: boolean; days: DayHealth[]; today: Intraday | null;
  syncedAt: number | null; goals: Goals; layout: HomeLayout; backfilledAt?: number | null; sources?: HealthSource[];
  /** Água anotada pela pessoa no app (litros por dia, yyyy-mm-dd). Nenhum relógio mede; só no aparelho. */ water?: Record<string, number>;
  /** Cada anotação de água com a hora (gráfico do dia da Hidratação): yyyy-mm-dd → [ms, litros]. */ waterLog?: Record<string, [number, number][]>;
  attemptAt?: number | null; // última tentativa, mesmo com leitura falhando
  dataVersion?: number; // 2 = histórico já relido com o cálculo de sono corrigido
  denied?: Group[]; // grupos sem permissão na última leitura (escondidos; ao voltar, relê o histórico)
  fullTries?: number; // leituras do histórico que terminaram com algum erro
};
