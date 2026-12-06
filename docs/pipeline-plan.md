# Plan del pipeline de ejecución (cohortes capturadas → `data/findings/*.json`)

Plan sin código. Etiquetas: [medido] (sale de un fichero o del ledger) / [inferido] (estimación, con su cálculo).
Decisiones de Alejandro del 2026-12-05 al final (§ Decisiones). Lo pendiente depende de la prueba del 6-dic (§ i).

## 0. Principios

- **Una sola fuente de verdad para el formato de salida:** el pipeline valida cada `findings/*.json` con los mismos schemas zod
  que la web. Los importa de `web/lib/schemas.ts` por ruta relativa: zod se resuelve desde `web/node_modules` y no se añade ninguna
  dependencia a la raíz. La prueba del 6-dic confirma que tsx lo resuelve. Si la validación falla, no se escribe el fichero.
- **Raw primero, análisis después.** Las etapas con red (1–3) solo descargan y guardan. Las etapas 4–6 no hacen llamadas, son
  deterministas y se pueden repetir desde los raw.
- **Cada token se censura en su propia descarga:** `lastObservedHour` = hora de su OHLCV − margen de estabilidad (provisionalmente 0;
  se revisa con la lectura 2, el 8-dic).
  - **Hora de descarga = la PRIMERA `t_request`** de los OHLCV del token (curva, destino y pools extra): la última hora completa antes de
    ella es la última observada. Es conservador: la `t_request` es anterior a la respuesta (decisión de Alejandro, 6-dic). El piloto usaba
    la hora del fichero raw (la de la respuesta); la regresión con el piloto usa la suya para comparar igual con igual.
- **Presupuesto con el cliente de siempre** (`scripts/lib/cg.ts`, scope `pipeline`): ledger, tope, subpresupuestos y lock.

## a) Etapas: entrada y salida en disco

Directorio de trabajo por lote: `data/raw/pipeline/run/<lote>/` (no va al repo). Los checkpoints son JSONL de solo añadir, con una
línea por unidad terminada.

| # | Etapa | Entrada | Salida | Llamadas |
|---|---|---|---|---|
| 0 | **Población** | `data/raw/snapshots/cohorts-*.jsonl`, `data/raw/pilot/pilot-tokens.json` | `population.jsonl`: una línea por token con mint, pool de la curva, launchpad, cohorte, `pool_created_at`, página de pump-fun, fracción de muestreo y peso | 0 |
| 1 | **`pools/multi` de la curva** (lotes de 50) | `population.jsonl` | `pm.jsonl` (por pool: `t_request`, `reserve_in_usd`, `launchpad_details`, fichero raw) | 1 por 50 pools |
| 1b | **`pools/multi` del destino** (solo los graduados) | `pm.jsonl` → `migrated_destination_pool_address` | `pm.jsonl` | 1 por 50 destinos |
| 2 | **Pools del token**: `tokens/multi?include=top_pools` (lotes de 50) si se acepta H-TM; si no, `tokens/{mint}/pools` con R1 | `population.jsonl` + `pm.jsonl` | `tp.jsonl` (por token: pools en los que el mint es el token **base**, sin la curva ni el destino; fuente: `tm` o `tp`) | H-TM: 1 por 50 tokens · R1: 1 por token graduado + 5 % de los no graduados |
| 3 | **OHLCV horario** (`hour`, `limit=1000`) | `pm.jsonl` + `tp.jsonl` | `ohlcv.jsonl` (por pool: nº de velas, primera y última, `t_request`, fichero raw) | 1 por pool |
| 3b | **Token info** (solo la muestra de P1) | `population.jsonl` (muestra estratificada) | `tokeninfo.jsonl` | 1 por token de la muestra (≤ 5.500) |
| 4 | **Serie horaria por token** | raw de 1–3 | `data/derived/<lote>/series.jsonl` (volumen por hora desde h = 0 y `lastObservedHour`) | 0 |
| 5 | **`deathOf` + reserva en la misma pasada** | `series.jsonl` + `pm.jsonl` | `data/derived/<lote>/tokens.jsonl` (estado `deathOf`, T, h\*, reviviscencias, "activo ahora", reserva y sus dos horas; marca si se separan > 1 h) | 0 |
| 6 | **KM, log-rank y señales → findings** | `tokens.jsonl` de todos los lotes + censo on-chain | `data/findings/{km,naive,signals,chain}.json`, validados con `SCHEMAS` | 0 |

**Orden real dentro de un lote:**
- Las etapas 1 → 1b → 2 → 3 se ejecutan **por bloques de 50 tokens**, no etapa por etapa sobre toda la población.
- Así el `pools/multi` de cada pool se pide justo antes de su OHLCV (CLAUDE.md § Alcance); en un bloque pasan unos 20–40 s entre los dos.
- **Al reanudar, si el `pools/multi` de un bloque tiene más de 1 h y su OHLCV no está hecho, se pide de nuevo** (decisión 9;
  1–2 llamadas por bloque).

**Detalles por etapa:**
- **0. Población:**
  - corte de edad de spike.md: < 7 d en `captured_at`;
  - fuera los pilotos, por `base_token_mint` **y** por `pool_address`: [medido] los 300 están en la cohorte 12-02, 50 por launchpad;
  - las capturas son disjuntas (cada una se hace contra las anteriores); aun así se deduplica por mint, y si hay duplicados se avisa.
- **2. Pools del token:** se descartan los pools en los que el mint es el *quote*. [medido] spike.md § e: `TP` trae pools de otros
  tokens emparejados contra este.
- **3. OHLCV:**
  - [medido] spike.md § c: con `hour`, una llamada cubre las 1.000 h anteriores a ahora;
  - [inferido] el token más antiguo (11-22) tendrá ~20 d = ~480 h el 12-dic, así que basta 1 llamada por pool;
  - si una respuesta trae 1.000 velas, se pagina con `before_timestamp` y se registra.
- **3b. Token info:**
  - muestra aleatoria estratificada por launchpad, ≤ 5.500 tokens, con semilla fija;
  - las señales P1 de metadatos se publican **como evaluadas sobre esa muestra** (n propio, distinto del n de KM).
- **4. Unión de series:**
  - de la curva, las velas hasta la hora de `completed_at`, incluida;
  - del destino, desde la hora de `completed_at`, incluida;
  - de los demás pools, todas;
  - en la hora de la graduación se suman curva y destino: son operaciones distintas y no se cuentan dos veces;
  - el volumen de la curva **después** de `completed_at` no cuenta como negociable (lección de rug-radar): se excluye y se cuenta aparte.
- **5.** `deathOf` de `src/survival/death.ts`, sin cambios. De aquí sale la fila de la matriz "vivo por reserva" frente a "vivo por
  actividad" (> $0, ≥ $100, ≥ $1.000; `no_info` aparte).
- **6.**
  - Funciones de `src/survival/`.
  - **IC de pump-fun: bootstrap por página** (conglomerados de 20 pools consecutivos) en vez de Greenwood. Se anota en la metodología
    de la web.
  - **IC donde Greenwood no está definido** (S = 1 sin ninguna muerte todavía, o S = 0): **IC binomial exacto** sobre las filas en
    riesgo en ese punto, n: S = 1 → [(α/2)^(1/n), 1]; S = 0 → [0, 1 − (α/2)^(1/n)] (decisión de Alejandro, 6-dic). Implementado en
    `exactEdgeCi` (`scripts/pipeline/lib/findings-out.ts`); `km.json` cuenta en `meta.params.ci_exact_edges` cuántos puntos lo usan.
  - `chain.json` sale del censo de Helius ya hecho: 0 llamadas.
  - `naive.json` lleva `confusion_sets` + `megafilter_by_age` (el formato de la web).
  - Cada fichero lleva `meta` y se escribe en un temporal que luego se renombra.

## b) Población

| Cohorte | Ventana de creación | Tokens en el análisis | Lote | Fuente |
|---|---|---|---|---|
| captura 1 (12-02) | 11-22 → 12-02 19:54Z | **28.470** (28.770 − 300 del piloto) | 1 | [medido] spike.md § Regla de análisis; piloto |
| captura 2 (12-04) | 12-02 19:44Z → 12-04 18:30Z | **10.467** | **2** | [medido] `cohorts-2026-12-04.jsonl` |
| captura 3 (8-dic) | 12-04 18:30Z → 12-08 ~18:30Z (~96 h) | **~21.600** | 2 | [inferido] 224,6 pools/h (captura 2) × 96 h |
| captura 4 (11-dic) | 12-08 → 12-11 ~18:30Z (~72 h) | **~16.200** | 2 | [inferido] 224,6 × 72 h |
| **Total** | | **~76.700** | | |

Por launchpad (captura 1 sin piloto · captura 2): pump-fun 9.548 · 2.827; meteora-dbc 11.644 · 3.750; raydium-launchlab 3.242 · 865;
stonkfun 2.208 · 2.505; letsbonk-fun 1.089 · 192; bags-fm 739 · 328.

**pump-fun muestreado:**
- [medido] fracción **real** (páginas cuyos pools están en el fichero / páginas del marco): 496/13.339 = 0,037184 en la captura 1 y
  147/3.921 = 0,037490 en la captura 2; las capturas 3 y 4 llevan la suya. En la captura 1 se sortearon 500 páginas, pero 4 se
  descartaron por poca densidad (spike.md § Límites): **posible sesgo menor**, anotado en la metodología;
- cada token lleva su peso, 1/f;
- dentro de pump-fun el muestreo es uniforme, así que el peso no cambia la curva de KM, pero sí los totales de población y la
  combinación de capturas con fracciones distintas;
- los launchpads no se agregan nunca;
- el muestreo es por páginas, así que los IC salen del **bootstrap por página** (decisión 6).

## c) Presupuesto (decisión 1: R2)

Costes unitarios:
- [medido] spike.md § h:
  - `pools/multi`: 50 pools por llamada;
  - OHLCV `hour`: 1 por pool;
  - `tokens/{mint}/pools`: 1 por token.
- `tokens/multi`: 50 tokens por llamada según la doc (plan Analyst o superior); se comprueba el 6-dic.
- [medido] Tasa de graduación (spike.md § e, n = 200 por launchpad): meteora-dbc 88,5 % · bags-fm 55 % · raydium-launchlab 2,5 % ·
  stonkfun 2 % · letsbonk-fun 1,5 % · pump-fun 1 %.
- **Desconocido: `o`**, los demás pools por token con el token como base. Se mide el 6-dic; aquí va con `o` = 0 y `o` = 0,2.

### Llamadas por etapa y cohorte

| Cohorte | Tokens | Graduados [inf] | `tokens/multi` (H-TM) | `tokens/{mint}/pools` (R1) | `pools/multi` | OHLCV, H-TM (o = 0 … 0,2) | OHLCV, R1 (o = 0,2 solo en los consultados) |
|---|---|---|---|---|---|---|---|
| 12-02 | 28.470 | 10.948 | 570 | 11.824 | 789 | 39.418 … 45.112 | 41.783 |
| 12-04 | 10.467 | 3.602 | 210 | 3.945 | 283 | 14.069 … 16.162 | 14.858 |
| captura 3 [inf] | 21.564 | 7.420 | 432 | 8.128 | 581 | 28.984 … 33.297 | 30.610 |
| captura 4 [inf] | 16.172 | 5.565 | 324 | 6.096 | 436 | 21.737 … 24.972 | 22.957 |
| **Total** | **76.673** | **27.535** | **1.536** | **29.993** | **2.089** | **104.208 … 119.543** | **110.208** |

### Topes (R2). En `budget.ts` **no se cambian hasta después de la prueba del 6-dic**

**Aplicados el 6-dic** (tras la prueba; sustituyen a la columna "Tope R2"): total **230.000** · tokenpools **85.000** · graduation **3.000** ·
ohlcv **135.000** · tokeninfo 6.000 · el resto igual (subidos de 215.000 / 80.000 / 125.000 tras el dry-run, para que quepa el `o` alto
y las páginas 2). Encaje con el `o` medido: § H-TM → Resultado.

| Subpresupuesto | Tope actual | Tope R2 | Necesario | ¿Cabe? |
|---|---|---|---|---|
| total | 150.000 | **165.000** | H-TM ~137.000 · R1 ~156.000 (con lo de abajo) | sí |
| tokenpools | 40.000 | **pendiente:** 3.000 con H-TM · 32.000 con R1 | 1.536 · 29.993 | sí |
| graduation (`pools/multi`) | 2.000 | **2.500** | 2.089 + repeticiones al reanudar | sí |
| ohlcv | 90.000 | **115.000** | H-TM 104.208 + 76.673 × `o` · R1 ≤ 110.208 | **H-TM solo si `o` ≤ 0,14** [inferido: (115.000 − 104.208) / 76.673]; si no, plan B |
| tokeninfo | 6.000 | 6.000 | ≤ 5.500 (muestra) | sí |
| capture | 6.000 | 6.000 | 546 gastadas + ~1.950 de las capturas 3 y 4 [inf] | sí |
| demo | 4.000 | 4.000 | página "comprobar un token" | sí |
| stability | 300 | 300 | 20 gastadas + 80 de las lecturas 2 y 3 | sí |
| meta | 50 | 50 | `/key` | sí |
| naive | 1.000 | 1.000 | 150 gastadas; la reserva sale de la etapa 1 | sí |

- [medido] Gastadas en `pipeline`: 716.
- [medido] Créditos de CoinGecko: 497.777 en la última lectura de `/key` (2026-12-03T18:10:42Z). Se vuelve a leer el 6-dic, con la fecha
  de reinicio y el límite real.

### Hipótesis H-TM: `tokens/multi` en vez de `tokens/{mint}/pools`

`/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` acepta hasta 50 direcciones por llamada (doc, plan Analyst o superior).
- **Duda:** la doc dice que devuelve "el pool más líquido de cada token", y no sabemos si eso limita la lista de `top_pools`.
- La respuesta de ejemplo trae `completed_at` y `migrated_destination_pool_address`.
- **Prueba (6-dic):** por token se compara el conjunto de pools (con el token como base) de `tokens/multi` frente a `tokens/{mint}/pools`,
  pedidos a la vez.
- **La muestra fuerza los casos con pools extra** (`scripts/pipeline/htm-sample.ts`, sin llamadas →
  `data/raw/pipeline/run/htm/htm-sample.json`, semilla 20261206). Son **104 tokens**:
  - **A, 14 casos con pools extra asegurados en disco.** Su respuesta guardada de `tokens/{mint}/pools` lista un pool con el token
    como base que no es ni la curva ni el destino:
    - 12 del conjunto A de spike.md § c (meteora-dbc de ~67 días con un pool `pumpswap` de terceros; en 2 de ellos la respuesta ni
      siquiera trae la curva);
    - HCnvnxJK… (stonkfun, con `meteora-damm-v2`) y 8AYRTqCY… (letsbonk-fun, con `meteora`), de spike.md § e.
  - **B, 13:** los demás tokens con respuesta guardada (solo curva + destino).
  - **C, 47:** graduados de la muestra `pools/multi` de spike.md § e: todos los de los launchpads pequeños, 20 de meteora-dbc y 20 de bags-fm.
  - **D, 30:** 5 no graduados por launchpad, de la misma muestra.
  - Pilotos fuera.
- **El informe da el n de cada criterio:**
  - tokens comparados;
  - tokens con algún pool extra (según cada endpoint);
  - **tokens con volumen fuera de la curva y el destino**: algún pool extra con volumen > 0 en su OHLCV `day` desde la creación
    (1 llamada por pool extra; ≤ 60).
- **Si hay menos de 10 tokens con volumen fuera de la curva y el destino, la prueba NO decide y se amplía.** Lo que hay en disco no
  asegura ninguno: los 14 pools extra guardados tienen `volume_usd.h24` = 0 y no tenemos su OHLCV.
- **Cobertura ampliada:** en la prueba de punta a punta (50 por launchpad) se pide **también `tokens/{mint}/pools` para los 300 tokens**
  (modo `both` de `run.ts`). La comparación cubre **~404 tokens** (104 de `htm-sample.json` + 300), y `o` se mide sobre el endpoint completo.
- **Qué se compara:** por token, el conjunto de **pools extra** (token como base, ni la curva ni el destino, que se conocen por
  `pools/multi`) que da cada endpoint. Se informa también de la coincidencia del conjunto completo.
- **Volumen:** cada pool extra lleva su OHLCV.
  - En los 104 de `htm-sample.json`: 1 llamada `day` por pool extra (hay tokens de ~67 días).
  - En los 300: se usa el OHLCV `hour` que `run.ts` ya pide para cada pool extra. Cubre 1.000 h, más que la edad de esos tokens, así que
    da el mismo dato sin otra llamada.
  - "Con volumen" = suma de volumen > 0.
- **Regla de decisión** (`scripts/pipeline/htm-compare.ts`):
  - **Si hay ≥ 10 tokens con volumen fuera de la curva y el destino:** se acepta H-TM si los pools extra coinciden en **≥ 99 % de los tokens**
    y en el **100 % de los que tienen volumen**.
  - **Si hay < 10:** se acepta H-TM y **se publica la cota**, contando cada token en el que `tokens/multi` no cubre un pool extra con volumen
    (k de n): con k = 0, < 3/n al 95 % (regla del tres); con k > 0, IC exacto de Clopper-Pearson al 95 %.
  - En los dos casos, el informe lista cada discrepancia.
- **Si no se acepta**, R1: `tokens/{mint}/pools` para los graduados y para una auditoría aleatoria del 5 % de los no graduados. Con la auditoría
  se mide cuánto volumen de otros pools se pierde, y esa cifra se publica. Tope: 32.000.
- **Ojo** [medido en la doc, sin llamada]: en la respuesta de ejemplo de `tokens/multi`, un token graduado trae **1 solo pool** en `top_pools`
  (el destino, sin la curva). Es el caso que la prueba tiene que detectar.

#### Resultado (6-dic)

Fuentes: `data/derived/htm/htm-report.{json,md}` (`htm-compare.ts`) y `data/derived/htm/o-by-launchpad.{json,md}`
(`scripts/pipeline/o-measure.ts`, 0 llamadas, desde los checkpoints de `run/test` y `run/htm`).

- [medido] **H-TM RECHAZADA** (regla estricta): 43 tokens con volumen fuera de la curva y el destino; `tokens/multi` pierde un pool con volumen
  en 33 de ellos. Coincide el conjunto de pools extra en 369 de 402 (91,79 %). `top_pools` trae **1 solo pool** en los 402 tokens.
- **Decisión (Alejandro, 6-dic): `tokens/{mint}/pools` para TODOS los tokens, sin R1.** No se quiere dar por muerto un token que se negocia en otro pool.
  `run.ts --stage2 tp` es ahora el modo por defecto; `tm` queda solo para `htm-compare.ts`.
- [medido] **`o` por launchpad** (prueba de punta a punta: 50 tokens aleatorios por launchpad, cohorte 12-02, sin pilotos; pools en los que
  el token es la base, ni la curva ni el destino):

| launchpad | n | con algún pool extra | % [IC 95 % Clopper-Pearson] | pools extra | `o` | `o` alto [inf] | graduados |
|---|---|---|---|---|---|---|---|
| pump-fun | 50 | 1 | 2,0 % [0,1 – 10,7] | 1 | 0,020 | 0,106 | 1 |
| meteora-dbc | 50 | 18 | 36,0 % [22,9 – 50,8] | 18 | 0,360 | 0,508 | 44 |
| raydium-launchlab | 50 | 0 | 0,0 % [0,0 – 7,1] | 0 | 0 | 0,071 | 1 |
| letsbonk-fun | 50 | 0 | 0,0 % [0,0 – 7,1] | 0 | 0 | 0,071 | 1 |
| stonkfun | 50 | 1 | 2,0 % [0,1 – 10,7] | 3 | 0,060 | 0,319 | 2 |
| bags-fm | 50 | 0 | 0,0 % [0,0 – 7,1] | 0 | 0 | 0,071 | 29 |

  - `o` alto [inferido] = extremo superior del IC × pools extra por token entre los que tienen alguno (mínimo 1). Se usa para el peor caso del presupuesto.
  - Los 20 tokens con pools extra tienen volumen en ellos (OHLCV `hour` > 0). Ningún token pidió página 2 de `tokens/{mint}/pools`.
- [medido] **Tokens con pools extra SIN graduar: 0.**
  - De punta a punta: 0 de los 20 con pools extra; **0 de 222 no graduados** tienen algún pool extra (IC 95 % CP 0 – 1,7 %).
  - Muestra forzada de H-TM (102 tokens, no es una tasa): 0 de los 23 con pools extra. Su graduación sale de `htm-sample.json` (spike.md § e),
    porque `tokens/{mint}/pools` no trae `launchpad_details` de la curva (0 de 102).
  - Por launchpad, todo 0: pump-fun 0 · meteora-dbc 0 · raydium-launchlab 0 · letsbonk-fun 0 · stonkfun 0 · bags-fm 0.
  - **Esta cifra no justifica por sí sola no usar R1:** con estos datos, R1 no habría perdido ningún token. La decisión de pedirlo para todos
    compra cobertura (cota superior ~1,7 % de los no graduados) a cambio de ~46.700 llamadas más que R1 en los dos lotes [inferido:
    tokenpools 76.673 frente a 29.993 de R1, § c].
  - **Decisión (Alejandro, 6-dic): se mantiene `tokens/{mint}/pools` para todos.** Motivos: R1 necesitaría código nuevo a 4 días de la
    descarga; el coste (~46.700 créditos, ~1,9 h nocturnas a 420 RPM) cabe; da cobertura total en vez de una cota. El dato "0 de 222"
    se publica tal cual.
- [medido] **`o` ponderado por la población del lote:** lote 1 (12-02, 28.470 tokens) **0,159** (alto 0,281) · lote 2 (12-04 + capturas 3 y 4,
  48.203 tokens [inf]: las capturas 3 y 4 se reparten con la mezcla de launchpads de 12-04) **0,149** (alto 0,297).

#### Dry-run con `o` medido (6-dic, 0 llamadas; `run.ts --stage2 tp`, sin token info)

| Lote | Tokens | graduation | tokenpools | ohlcv (`o` medido · alto) | Total (`o` medido · alto) | a 420 RPM |
|---|---|---|---|---|---|---|
| 1 (`--lote 1 --cohort 12-02`) | 28.470 | 981 | 28.470 | 43.934 · 47.418 | **73.385 · 76.869** | **2,91 h · 3,05 h** |
| 2 (`--lote 2 --cohort 12-04 --inferred-tokens 37736`) | 48.203 (37.736 [inf]) | 1.660 | 48.203 | 71.961 · 79.091 | **121.824 · 128.954** | **4,83 h · 5,12 h** |

- 420 RPM [inferido]: limitador a 450 RPM con 4 en vuelo. [medido] En la prueba, la latencia más la espera de turno fue de 0,571 s de media
  (n = 730, `t_request` → raw), así que el techo con 4 en vuelo es ≈ 4 × 60 / 0,571 ≈ 420 RPM.
- **Presupuesto de los dos lotes juntos** (más lo gastado: 1.600 en total, 12 graduation · 411 tokenpools · 431 ohlcv):
  - con `o` medido, cabe: graduation 2.653 / 3.000 · tokenpools 77.084 / 80.000 · ohlcv 116.326 / 125.000 · total 196.809 / 215.000
    (más token info ≤ 5.500 y capturas 3 y 4 ~1.950 → ~204.300);
  - **con `o` alto, ohlcv NO cabía en 125.000: 126.940 (−1.940)**, y el total quedaba en ~215.000 con token info y capturas. Con los topes
    nuevos (135.000 y 230.000) cabe: ohlcv 126.940 / 135.000 · total ~215.000 / 230.000;
  - tokenpools: 77.084 / 85.000 con los topes nuevos (antes 2.916 de margen sobre 80.000), y las páginas 2 de `tokens/{mint}/pools` no se cuentan (0 de 300 en la prueba).
  - Los destinos se estiman con las tasas de graduación de spike.md § e hasta que se conoce `pools/multi`.

### Plan B (reserva, no se aplica ahora)

Si el tiempo o el presupuesto aprietan (por ejemplo, `o` > 0,14 con H-TM, o un lote que no acaba en una noche):
- se muestrea la **captura 4** en los launchpads con mucho n (meteora-dbc, pump-fun y stonkfun), con una muestra aleatoria estratificada
  y su peso;
- los launchpads pequeños (raydium-launchlab, letsbonk-fun y bags-fm) se mantienen enteros.

La captura 4 solo aporta horizontes cortos (≤ 4 d de seguimiento), así que es la que menos se pierde.

## d) Reanudable y paralelo (decisión 4)

- **Paralelo:**
  - 3 llamadas en vuelo a la vez, con el **limitador global de `cg.ts` a 300 RPM**: turnos reservados, el mismo para los 3;
    **desde el 6-dic: 4 en vuelo y 450 RPM** (límite real 500 según `/key`; el margen es para "comprobar un token" y los reintentos);
  - backoff ante 429 y 5xx (ya en `cg.ts`: 3 reintentos, `retry-after`);
  - parada limpia en la **4.ª respuesta 429 seguida**: `cg.ts` tolera 3 (`MAX_CONSECUTIVE_429 = 3`) y lanza `RateLimitStopError`
    en la siguiente (test propio en `tests/cg.test.ts`).
- **Checkpoint por etapa y por pool o token** (`pm.jsonl`, `tp.jsonl`, `ohlcv.jsonl`, `tokeninfo.jsonl`):
  - la línea se escribe **después** de guardar el raw y apuntar la llamada en el ledger, con una sola escritura;
  - al arrancar se leen los checkpoints y se salta lo hecho;
  - una última línea truncada se descarta y se avisa;
  - nada se reescribe en sitio.
- **Errores:** un 404 o 422 se apunta como estado terminal (`error`) y no se reintenta.
- **Parada limpia al llegar al tope** (`BudgetExceededError`):
  - no se lanza ninguna llamada nueva;
  - se esperan las que están en vuelo y se escriben sus líneas;
  - se escribe `progress.json` (temporal + renombrar);
  - códigos de salida: 0 = terminado · 2 = tope · 3 = 429 · 1 = otro error.
- **Corte brusco** (corte de luz, `kill -9`, suspensión de WSL): las llamadas que estaban en vuelo, **como mucho 3**, quedan en el
  ledger y en raw pero sin línea de checkpoint, así que **se repiten al relanzar**. Aceptado (Alejandro, 2026-12-05): cuesta ≤ 3 llamadas
  por corte. Las paradas controladas (error, tope o 429) no repiten nada: lo comprueban los tests.
- **Lock por scope** (`BudgetStore`): no puede haber dos ejecuciones a la vez.
- **Las etapas 4–6 no tienen estado:** se rehacen enteras desde los raw, con temporal + renombrar.

## e) Modos

- `--dry-run`:
  - cuenta las llamadas pendientes por subpresupuesto, con las tasas de spike.md § e para los graduados aún desconocidos;
  - **no crea el cliente HTTP** (hay un test que lo comprueba);
  - imprime la tabla de presupuesto y la duración estimada.
- `--limit N`: N tokens por launchpad, aleatorios con semilla fija y estratificados.
- `--cohort 12-02|12-04|cap3|cap4` (se puede repetir) y `--lote 1|2|test`, que define el directorio de trabajo.
- `--concurrency K`: 3 por defecto.
- `--sink derived|findings`: la prueba escribe en `data/derived/test/`, nunca en `data/findings/` (la web lo mostraría).

## f) Ejecución nocturna

- Se lanza fuera de Claude Code, desde la raíz:
  `nohup node --import tsx scripts/pipeline/run.ts --lote 1 > data/raw/pipeline/run/lote1/run.log 2>&1 &`.
  La clave se lee de `.env` con dotenv y nunca se imprime: el log usa el mismo `redact` que el ledger.
- **Log de progreso cada 60 s:** etapa, bloques y tokens hechos de los totales, llamadas gastadas por subpresupuesto, RPM de los
  últimos 5 min, ETA y última respuesta no 200. Se sigue con `tail -f`.
- **Antes de lanzarlo:**
  - `--dry-run` del mismo lote;
  - comprobar que Windows no suspende el equipo: WSL se congela si se suspende;
  - copia de `data/raw` hecha.
- **Si se cae a mitad:**
  - código 1 o caída del equipo: relanzar **el mismo comando**, que reanuda donde iba;
  - código 3 (429): esperar 10 min y relanzar;
  - código 2 (tope): no relanzar; decidir con Alejandro (plan B).
  - Los tokens que se descargan más tarde quedan censurados más tarde (cada uno en su propia descarga): no hay que hacer nada más.
  - Si una caída deja un bloque con el `pools/multi` de hace más de 1 h, se repite solo ese bloque.

## g) Duración estimada (decisión 3: 12-04 pasa al lote 2)

- [medido] **El ritmo real en serie es de 113–149 RPM**, no 300. Rachas más largas del ledger: capture 546 llamadas en 290 s,
  naive 82 en 33 s y stability 10 en 5 s.
- Con 3 en paralelo se espera llegar a ~300; se mide el 6-dic.
- [inferido] Con `o` = 0,2; token info no incluido (≤ 5.500, se reparte entre los lotes):

| Lote | Cohortes | Llamadas H-TM | Llamadas R1 | a 300 RPM | a 130 RPM (en serie) |
|---|---|---|---|---|---|
| **1 (noche del 10)** | 12-02 | ~46.500 | ~54.400 | **2,6 h** (H-TM) · **3,0 h** (R1) | 6,0 h · 7,0 h |
| **2 (noche del 11)** | 12-04 + capturas 3 y 4 | ~76.700 | ~87.900 | **4,3 h** (H-TM) · **4,9 h** (R1) | 9,8 h · 11,3 h |

- Con la cohorte 12-04 en el lote 2, tiene 6,6–8,6 d de seguimiento en lugar de 5,6–7,6 d.
- El horizonte de 14 d solo lo alcanzan los tokens de la captura 1 creados antes del ~11-26: con menos de 30 en riesgo saldrá "no data".

## h) Tests previstos

`deathOf` ya está cubierto (21 tests). Faltan:
- **Unión de series** (función pura):
  - curva hasta la hora de `completed_at` y destino desde ella;
  - hora de graduación con los dos pools sumados;
  - volumen de la curva tras `completed_at` excluido y contado;
  - pools de quote excluidos;
  - token sin destino;
  - otros pools sumados;
  - sin doble conteo;
  - `lastObservedHour` = hora del OHLCV − margen.
- **Checkpoint y reanudación** (cliente simulado):
  - caída forzada en la llamada k → relanzar → mismo resultado, n llamadas en total y ninguna duplicada;
  - última línea truncada descartada;
  - tope → parada limpia con código 2 y sin líneas a medias;
  - `pools/multi` de más de 1 h → se repite solo ese bloque;
  - el lock impide dos ejecuciones.
- **Paralelo:** con 3 en vuelo y un reloj simulado, nunca más de 300 llamadas en ninguna ventana de 60 s; un 429 aplica backoff y
  la 4.ª respuesta 429 seguida para (código 3).
- **Modos:**
  - `--dry-run` no hace ninguna llamada y su recuento coincide con el de una ejecución simulada;
  - `--limit` es determinista con la semilla;
  - `--sink derived` nunca escribe en `data/findings/`.
- **Población:** pilotos excluidos por mint y por pool; corte de edad; duplicados entre capturas; peso de pump-fun; muestra de token info
  estratificada.
- **Bootstrap por página:** con conglomerados sintéticos muy correlacionados, el IC es más ancho que el de Greenwood; con conglomerados
  independientes, parecido.
- **Validación de salida:**
  - el pipeline importa `web/lib/schemas.ts` con tsx y zod se resuelve;
  - cada `findings/*.json` generado pasa `SCHEMAS[name].parse`;
  - un objeto que no lo pasa no deja fichero;
  - extremo a extremo con raw sintéticos → `km.json` que la web carga.
- Como siempre, romper el código a propósito para comprobar que cada batería lo detecta.

## i) Prueba pequeña: 6-dic (decisión 10). Tope: 1.500 llamadas del scope `pipeline`

| Parte | Qué mide | Llamadas [inferido] | Subpresupuesto |
|---|---|---|---|
| `/key` | créditos restantes, fecha de reinicio y límite real | 1 | meta |
| De punta a punta (`run.ts --stage2 both`) | 50 tokens por launchpad (300, de la cohorte 12-02, sin pilotos): mide `o` y el RPM en paralelo; reanudación real (se corta a mitad y se relanza) | `pools/multi` 6 + 1–6 de destinos + `tokens/multi` 6 + `tokens/{mint}/pools` 300 (+ páginas 2) + OHLCV `hour` 300 curvas + ~75 destinos + 300 × `o` + token info 30 (5 por launchpad) = **~720–780** con `o` ≤ 0,2 | graduation · tokenpools · ohlcv · tokeninfo |
| H-TM (`htm-compare.ts`) | `tokens/multi` frente a `tokens/{mint}/pools` en los 104 de `htm-sample.json`; reutiliza los 300 de arriba | 3 `tokens/multi` + 104 `tokens/{mint}/pools` + 1 OHLCV `day` por pool extra (≥ 14 conocidos; ≤ 60) = **~120–170** | tokenpools · ohlcv |
| **Total** | | **~840–950** (margen para reintentos, páginas 2 y una posible ampliación de H-TM hasta 1.500) | |

Los 300 tokens de la prueba se vuelven a descargar en el lote 1: cada token se censura en su descarga final.

## Decisiones (Alejandro, 2026-12-05)

1. **Presupuesto:** R2, con topes de 165.000 en total, 2.500 de `pools/multi` y 115.000 de ohlcv. El tope de tokenpools depende de H-TM:
   3.000 si se acepta y 32.000 con R1 si no. Los topes de `budget.ts` se cambian **después** de la prueba.
2. **H-TM:** se prueba el 6-dic sobre ~404 tokens (104 forzados + los 300 de punta a punta, con los dos endpoints). Con ≥ 10 tokens con
   volumen fuera de la curva y el destino: ≥ 99 % y 100 % de los que tienen volumen; con < 10, se acepta y se publica la cota (regla del
   tres o Clopper-Pearson). Si no se acepta, R1.
12. **429:** se para en la 4.ª respuesta 429 seguida, como hace el código.
13. **Fracción de pump-fun:** la real (496/13.339 en la captura 1), con el posible sesgo de las 4 páginas descartadas en la metodología.
14. **Corte brusco:** se aceptan ≤ 3 llamadas repetidas por corte (§ d).
3. **Lotes:** la cohorte 12-04 pasa al lote 2.
4. **Paralelo:** 3 a la vez, con el limitador global a 300 RPM, backoff ante 429 y parada limpia al llegar al tope.
5. **Token info:** muestra estratificada de ≤ 5.500 tokens. Las señales P1 de metadatos se publican como evaluadas sobre esa muestra.
6. **IC de pump-fun:** bootstrap por página (conglomerado), anotado en la metodología de la web.
7. **Fichero:** `naive.json` (CLAUDE.md y naive.md corregidos).
8. **Schemas:** se importan de `web/lib/schemas.ts`. La prueba confirma que tsx resuelve zod.
9. **`pools/multi` de más de 1 h:** se repite.
10. **Prueba pequeña:** adelantada al 6-dic, con un tope de 1.500 llamadas (§ i).
11. **Plan B:** muestrear la captura 4 en los launchpads con mucho n, con peso, y mantener enteros los pequeños. Queda en reserva y no
    se aplica ahora.
