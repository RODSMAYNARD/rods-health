# Design da Saúde (rods-health)

Regra única: **tela monta peças do `src/kit.tsx`**. Peça nova ou variação vai no kit, nunca desenhada dentro de `src/screens`. Concorrente serve só de referência de função, nunca de visual. O `npm test` (`test/design.test.ts`) barra desenho em tela, cor solta e barra sem canto arredondado.

## Estrutura da tela
- `Screen` + `Header` do app; conteúdo em `ScrollView` com `padding 16`, `gap 14`.
- Ordem: `MockBand` (só no modo exemplo) → `HealthNotice` → `DayBar`/`DayNav` (seletor de dia) → cartão do topo → `RangeTabs` (7/30/90/180 dias) → gráficos → `HTitle` + cartões.
- `HTitle`: título de seção, 18 / peso 800.
- `HCard`: cartão, fundo `colors.surface`, `radius.lg`, padding 14, gap 10. Sem borda nem sombra.

## Tipografia
- Número principal: 28–34, peso 800, `tabular-nums`; unidade ao lado em 13–16, `colors.muted`.
- Texto de cartão 13–14; legenda e eixos 11–12 em `colors.muted`.
- Todo texto por `Text` (traduz) ou `PlainText` (números, datas). String nova = entrada em `pt.ts`.

## Cores (só do kit)
- Por métrica: `MC` (sono, estágios, coração, VFC, passos, FC mín/média/máx, estresse…).
- Estágios do sono: `STAGE_COLOR` (profundo, leve, REM, acordado).
- Estados do estresse: `STRESS_STATES` (Relaxado, Suave, Moderado, Alto).
- Status de leitura: `STATUS_COLOR.ok` / `.warn`. Escala de 5 níveis: `LEVEL_COLORS`. Zonas de FC: `ZONE_COLORS`.
- Interface: `colors.text`, `colors.muted`, `colors.border`, `colors.surface`, `colors.primary` (tema claro/escuro).

## Gráficos
| Peça | Uso |
|---|---|
| `DayChart` | curva de um dia (00–24 h ou a noite), eixo de valores, média tracejada, Mais baixo/Média/Mais alto embaixo |
| `PeriodChart` | um ponto ou barra por dia (7–180 dias), eixo à esquerda, faixa típica, `lines` extras com legenda, `kind="bar"` com cor por dia |
| `TrendChart` | tendência simples em barras (inclusive empilhadas por `parts`) ou linha |
| `Hypnogram` | estágios da noite + FC/SpO2 |
| `CumulativeLine` | acumulado do dia (passos) |

- **Barras:** largura 64% da vaga, canto arredondado `min(4, vaga × 0,25)`; empilhadas arredondam só o topo da coluna (e a base).
- **Linhas:** traço 2–2,5, retas entre dias (sem curva suave inventando picos), pontos 2,2 quando cabem.
- **Grade:** linhas `colors.border` 1 px; meta = tracejado `colors.text` 50%; média = tracejado na cor da métrica.
- **Gestos (todos):** 2 dedos ampliam, 1 dedo arrasta e toque lê valor + hora/data; chip `ZoomReset` "Ver tudo" volta. Período amplia até 7 dias; dia até 1 h.

## Seletor de dia
`DayBar` (kit) / `DayNav` (telas de dia): ‹ data › com legenda "Hoje", "Ontem" ou "Noite passada". O dia escolhido vale para todas as telas.

## Antes de entregar
1. `bash scripts/health-live-tsc.sh` (Reps) e `npm test` aqui.
2. Ver na moldura e comparar o elemento novo com o equivalente que já existia (zoom).
3. Passar pelo `impeccable` e dizer na resposta o que foi herdado do kit.
