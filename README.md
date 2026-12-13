# rods-health

Módulo de saúde e wearables (Apple Saúde no iOS, Health Connect no Android) usado pelo **Reps** e pelo **ProteinWay**.
Lê sono, batimentos, VFC, passos, calorias, SpO2 etc. do cofre de saúde do sistema, acumula até 365 dias no aparelho
(a 1ª leitura puxa 180 dias) e traz as telas Hoje, Sono, Coração, Atividade e Corpo, mais a tela de conexão.
Os dados ficam SÓ no aparelho.

## Instalar no app

```powershell
npm install github:RODSMAYNARD/rods-health
npx expo install react-native-health-connect @kingstinct/react-native-healthkit react-native-nitro-modules expo-build-properties react-native-svg @react-native-async-storage/async-storage
```

> O repositório é PÚBLICO (decisão do dono, 2026-12-04), então o EAS Build instala sem token. Nunca commitar chaves aqui.

## Ligar ao app (uma vez, antes de qualquer tela de saúde carregar)

```ts
// src/lib/healthHost.ts  (importar PRIMEIRO em cada rota de saúde e em quem usa o módulo)
import { configureHealth } from 'rods-health';
configureHealth({
  appName: 'Reps',
  storageKey: 'reps:health:v1',           // mantenha a chave antiga para não perder dados
  colors, radius, tr, locale,             // tema e idioma do app
  routes: { integrations: '/settings/integrations', measures: '/profile/measures', editProfile: '/profile/edit' },
  useProfile: () => { const { profile } = useStore(); return { profile }; },   // { units, birthYear }
  toDisplayDist, toDisplayWeight, weekdayShort,
  ui: { Text, PlainText, Screen, Header, Btn, Empty, IconButton, Sheet, TextLink, BarChart, Dialog, Section, Toggle, DateScroller, DayHeader },
});
```

## Rotas (arquivos finos no app)

```tsx
// src/app/health/sleep.tsx
import '../../lib/healthHost';
export { default } from 'rods-health/src/screens/sleep';
```

Telas: `index` (Hoje), `sleep`, `heart`, `activity`, `body` em `/health/*`, e `integrations` ("Health settings", pela engrenagem da tela Hoje; não existe mais em Settings).
`import { RecoveryCard, WorkoutHeartRateCard } from 'rods-health/src/cards'` para os cartões do Início e do detalhe do treino.

## Configuração nativa (no app.json de CADA app; exige build novo)

- plugins: `react-native-health-connect`, `["@kingstinct/react-native-healthkit", { NSHealthShareUsageDescription, NSHealthUpdateUsageDescription, background: false }]`,
  `["expo-build-properties", { android: { minSdkVersion: 26 } }]`.
- `android.permissions`: `android.permission.health.` + `READ_SLEEP`, `READ_HEART_RATE`, `READ_RESTING_HEART_RATE`, `READ_HEART_RATE_VARIABILITY`,
  `READ_STEPS`, `READ_EXERCISE`, `WRITE_EXERCISE`, `READ_ACTIVE_CALORIES_BURNED`, `READ_TOTAL_CALORIES_BURNED`, `READ_DISTANCE`, `READ_FLOORS_CLIMBED`,
  `READ_OXYGEN_SATURATION`, `READ_RESPIRATORY_RATE`, `READ_VO2_MAX`, `READ_WEIGHT`, `READ_BODY_FAT`, `READ_HEALTH_DATA_HISTORY`.
- Cada app precisa da própria declaração de Health Connect no Google Play, da capability HealthKit na Apple e da política de privacidade citando dados de saúde.

## Pulseira (H59 por Bluetooth) e "Medir agora"

Igual nos dois apps desde 13/12/2026 (antes ficava só no Reps). Sem tela em `src/band` (pode rodar na tarefa em segundo plano)
e a tela de parear em `src/band/screen`.

```ts
import { bandHealthBridge, bandKeysWithPrefix, configureBand } from 'rods-health/src/band';
configureBand({ keys: async () => bandKeysWithPrefix('proteinway:band') }); // Reps: chaves por conta
configureHealth({ ...resto, routes: { ...rotas, band: '/health/band' }, ...(Platform.OS === 'android' ? bandHealthBridge() : {}) });
```

- Rota: `src/app/health/band.tsx` com `export { default } from 'rods-health/src/band/screen';`.
- Pacote `react-native-ble-plx` no app, com o plugin no app.json e as permissões BLUETOOTH_SCAN, BLUETOOTH_CONNECT e
  ACCESS_FINE_LOCATION (até a API 30).
- Medir com o app fechado (só o Reps): o app agenda a tarefa e passa `background` no `configureBand`; a tarefa chama `runBandTask()`.
- Testes: `test/band/` (protocolo, leitura, driver com uma pulseira falsa e quadros reais).

## Textos

Os textos-base estão em inglês (os mesmos do Reps). O app traduz pelo `tr` que entrega no `configureHealth`; as chaves novas ficam no
dicionário do próprio app.

## Testes

Os cálculos ficam em `src/core/` (sem nada nativo). `npm test` roda no Node 24, sem dependências, no fuso America/New_York (para a virada de horário de verão).
