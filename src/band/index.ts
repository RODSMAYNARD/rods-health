/**
 * Pulseira do Rod's Health (H59 e outras QC por Bluetooth), igual no Reps e no ProteinWay.
 * Sem tela: pode ser importado na tarefa em segundo plano. A tela de parear é `rods-health/src/band/screen`.
 * O app instala `react-native-ble-plx` (com o plugin e as permissões no app.json) e chama `configureBand`.
 */
export * from './store';
export {
  bleAvailable, createBandDriver, ensureBlePermissions, isSupportedName, normalizeAddress, pickDay, STRESS_CONFIRMED,
  type BandDevice, type BloodPressureReading, type HealthBandDriver, type StressDay,
} from './device';
