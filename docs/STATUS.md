# STATUS — 2026-12-15 (vídeo y badges en el README. Antes, 13-dic: README final; horizonte descriptivo de P2 a 24 h publicado en `db9608b`; censura administrativa en `174d981`. Sesiones del 12, 11, 9 y 7 al 8-dic, abajo)

## 15-dic: vídeo y cabecera del README (0 llamadas, sin red)

- **Vídeo publicado**: https://youtu.be/noBPcxvz4uE. En el README, en la línea Video y como miniatura centrada (`hqdefault`) con un botón
  "Watch on YouTube" (`b4fd9c0`, `6cacb35`).
- **Badges** (shields.io, flat), cada uno comprobable desde el repo: node ≥24 (`engines`), TypeScript 7.0.2, Next.js 16.5.0, tests
  245 + 194 passing, typecheck clean (raíz y web), data CoinGecko API / Solana mainnet (read-only, Helius), demo live / video y
  license MIT. **Sin badge de CI:** no hay `.github/workflows`.
- **Tests (15-dic): `npm test` 245 de 245 y web 194 de 194 (22 ficheros)**; typecheck limpio en los dos. Ninguna cifra publicada cambia.
- Resuelto del pendiente del 13-dic: enlace del vídeo (hoy), `web/.env.example` (lo arregló Alejandro en `b3e90d0`) y push (hecho por Alejandro, `origin/main` en `1185105`).
- **Pendiente** (decisiones de Alejandro):
  - la ruta local de Windows sigue en el historial (`f3d7ae2`, 9-dic): quitarla exige reescribir la historia; decidir antes de hacer público el repo;
  - campo `"license"` en `package.json` y `web/package.json`;
  - las tablas de señales desbordan su columna a 1280 px (P1 1378/1158, P2 1472/1158).

Detalle y evidencia de cada cifra: `docs/spike.md`, `docs/pilot.md` y `docs/naive.md`. Decisiones vigentes: `CLAUDE.md`. Etiquetas: [medido] / [inferido].

## Qué funciona

- **Presupuesto por scopes** (`scripts/lib/budget.ts`, común): ledger, tope y subpresupuestos por scope; reserva atómica;
  lock y raw por scope; redacción del secreto en todo lo que se escribe; limiter con turnos reservados sin espera.
  - `scripts/lib/cg.ts` (CoinGecko): scopes **spike** (tope 3.000) y **pipeline** (tope 150.000: capture 6.000 · tokenpools 40.000 ·
    graduation 2.000 · ohlcv 90.000 · tokeninfo 6.000 · naive 1.000 · demo 4.000 · stability 300 · meta 50). Clave solo en el header.
  - `scripts/lib/helius.ts` (Helius JSON-RPC): scope **rpc** (tope 5.000: contrast 3.000 · meta 50), 5 peticiones/s. La URL lleva la clave
    y nunca se escribe: ledger y logs guardan solo el método y sus parámetros. Los errores JSON-RPC se guardan con código y mensaje.
- **Regla de muerte**: `deathOf` en `src/survival/death.ts`, función pura (regla vigente en `CLAUDE.md`): muerto, censurado en T = h\*
  o `no_info` (h\* = −1 sin 48 h observadas; fuera de KM).
- **Supervivencia** (`src/survival/`, funciones puras): `km.ts` (Kaplan-Meier, empates muerte antes que censura, IC Greenwood log-log,
  "sin dato" con < 30 en riesgo, pesos de frecuencia y de muestreo), `logrank.ts` (k grupos), `landmark.ts` (P2, L = 1 h) y
  `signals.ts` (precisión, recall, n, KM por grupo, log-rank y nº de señales probadas; nunca un promedio).
- **`npm test`: 194 de 194** y **web 155 de 155** (9-dic), sin red. Antes (6-dic): 159 y 115. Mutaciones de hoy: 24 de 24 en señales/chain/derive, 3 de 3 en la web, 24 de 24 en `/api/check`.
- (Día 4: `npm test` 76 de 76, `deathOf` 21, `cg` 29, `helius` 12, supervivencia 14.) Mutaciones detectadas: 11 de 11 en `deathOf`,
  8 de 8 en supervivencia, 7 de 7 en scopes, 5 de 5 en Helius y 2 de 2 en el test de concurrencia.
- **Cohortes**: captura 1 `data/raw/snapshots/cohorts-2026-12-02.jsonl` (29.241 pools; 28.770 en el análisis) y **captura 2**
  `cohorts-2026-12-04.jsonl` (**10.467** pools nuevos), combinables (misma fracción de pump-fun). Script: `scripts/pipeline/capture-cohorts.ts`.
- **Estabilidad del OHLCV**: `scripts/spike/dfh-fetch.ts h [spike|pipeline]` + `scripts/spike/h-stability-compare.ts <lecturaA> <lecturaB> [pools.json]`
  (la lista de pools es opcional; por defecto, los 40).
- **Sonda de indexación reciente**: `scripts/pipeline/recent-probe.ts sample|fetch`.
- **Obvia frente a correcta (b)**: `scripts/pipeline/naive.ts count|sample|fetch|analyze` (pregunta `naive`, tope propio de 300).
- **Contraste on-chain**: `scripts/rpc/mint-info.ts <mint> [meta|contrast]` (un `getAccountInfo` jsonParsed) y el **censo**
  `scripts/rpc/census.ts plan|run` + `scripts/rpc/census-analyze.ts` (`getMultipleAccounts`, 100 mints por llamada, reanudable).
- Piloto (`docs/pilot.md`), excluido del análisis final; hook pre-commit con gitleaks + comprobación literal de `.env`.

## 13-dic (noche): README final (0 llamadas, sin red)

- **README en inglés, sin ningún TODO**: hallazgos clave, llamadas, censo, Setup por componente, historia del hackathon sacada de
  `git log`, Limitations (la lista de Methodology), capturas y atribución de CoinGecko junto a cada bloque con sus datos.
  FINDINGS sigue en español.
- **`tests/readme-figures.test.ts`**: reconstruye cada cifra del README desde `data/findings/`; 9 de 9 mutaciones del README detectadas.
- **`data/findings/calls.json`** (`scripts/pipeline/calls-summary.ts`, desde los ledgers, que no se commitean): CoinGecko 180.934
  intentos (180.721 con 200), por endpoint; Helius 689. Una línea del ledger = un intento (reintentos incluidos).
- **Capturas** en `docs/screenshots/` (Overview, Launchpads, Signals P2, Obvious vs correct), a 1280 px contra `next dev` local.
- **Variables de entorno, desde el código** (sin leer ningún `.env*`). Pipeline: `COINGECKO_API_KEY` y `HELIUS_API_KEY`, desde
  `.env` en la raíz. Web: `CHECK_ENABLED`, `COINGECKO_API_KEY` y `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (o
  `KV_REST_API_*`), solo para `/check`; `FINDINGS_DIR` es opcional. En Vercel no hace falta ninguna mientras `/check` esté desactivado.
- **Pendiente:**
  - enlace del vídeo;
  - revisar `web/.env.example`: según `git log --stat` tiene 1 línea, y la web lee 4 variables para `/check`;
  - push (lo hace Alejandro).
- gitleaks sobre todo el historial: 210 commits revisados, ninguna fuga.

## 13-dic (tarde): revisión de la web publicada (0 llamadas, sin red; publicado en `db9608b`)

- **Nota del polvo, por regla** (`80a243e`): sale para cada launchpad del conjunto "curve + destination" donde "vivo por reserva" con
  > $0 supera al de ≥ $100 en más de n/2. Salen **meteora-dbc y bags-fm en los dos lotes**. Texto nuevo, solo con lo que dan las cifras
  ("some reserve but less than $100"); el polvo en dólares del destino está medido solo en meteora-dbc (FINDINGS § F2).
- **"99.583%"** sin espacio en el motivo de descarte del bootstrap por páginas (`d91c01b`, en el generador).
- **Señales P2, horizonte DESCRIPTIVO a 24 h desde el landmark** (25 h desde la creación; `early_horizon`): S con / sin con la regla de
  30 y `km_at_risk`. No es un test: m = 12, los estados, n, p e IC no cambian (signals-plan, punto 13). Motivo: a 7 d, 10 de los 12
  valores de S están retenidos. Commits `5571fc3` (generador) y `0d6f368` (web).
  - A 24 h: pump-fun 22,3% / 9,4% · meteora-dbc 5,1% / 7,6% · raydium-launchlab 23,7% / 15,4% · letsbonk-fun 27,3% / retenido (9 en
    riesgo) · stonkfun 33,5% / 26,5% · bags-fm retenido / retenido (23 y 7). Fuente: `data/findings/signals.json` de `db9608b`.
  - **Medido a 1280 px** (Chromium): en la celda del 14 d cada fila de P2 crecía de 314 a 536 px; en columna propia la altura no cambia
    y la tabla gana 122 px. Va en columna propia, solo en la tabla de P2. **Pendiente:** las tablas de señales ya desbordaban su
    columna antes (P1 1.378 px y P2 1.350 en 1.158; P2 ahora 1.472), con scroll horizontal dentro de la tabla; la página no desborda.
- **Publicado** (aprobación de Alejandro): `publish.ts --lotes 1,2 --write` sobre `0d6f368` (árbol limpio, 0 llamadas) → `db9608b`.
  `meta.params.code` = `0d6f368` con `dirty: false` en los 4. Diff contra `174d981`: solo `generated_at`, `code`, los 6 `early_horizon`
  y "99.583%"; ninguna otra cifra cambia (comparado campo a campo, igual que el dry-run).
- `npm test` 237 de 237; web 194 de 194. Mutaciones: 7 de 7 detectadas (nota del polvo 2, "%" 1, horizonte de 24 h 2, columna web 2).
- **Siguiente**: push (lo hace Alejandro).

## 13-dic: censura administrativa y revisión de la web (0 llamadas; `data/findings/` SIN escribir)

- **Regla corregida** (decisión de Alejandro, opción ii del diagnóstico; evidencia en FINDINGS § C1): lo que no es evento se censura en
  C = lastObservedHour − 48; `not_followed_48h` (C < 0) fuera de KM. La regla anterior (censura en h\*) es una variante de sensibilidad
  de `km.json`. naive: "vivo por la regla" = sigue en riesgo en C. Commits `c3c24c4`..`b3a9d9a`.
- **Web**: celda retenida corta (7 d y 14 d caben a 1280 px, medido en Chromium), Check desactivado, subtítulo de Signals, cohortes en
  la cabecera de cada conjunto, datum con separadores, ticks log en potencias de 10, nota del periodo (empieza el 25-11 por el corte de
  7 d de la captura 1) y nota del polvo de meteora-dbc. Commits `aff7ddd`..`5d5d64f`.
- `data/derived/{test,1,2}` re-derivados en local con la regla nueva. **Dry-run de `publish.ts --lotes 1,2` sobre `5d5d64f`**: cambian los 4
  ficheros (chain solo por `meta.params.code`). km 67.842 tokens; not_followed_48h: pump-fun 2.200, meteora-dbc 2.330, raydium-launchlab
  573, letsbonk-fun 61, stonkfun 246, bags-fm 192; señales 12, 7 se mantienen (los mismos).
- **Publicado** (aprobación de Alejandro): `publish.ts --lotes 1,2 --write` sobre `8473b40` (árbol limpio, 0 llamadas) → commit de datos
  `174d981`. `meta.params.code` = `8473b40` con `dirty: false` en los 4 ficheros; las cifras son las del dry-run (solo cambian
  `generated_at`, `code`, el nuevo `max_age_at_capture_h` y el formato del datum de exclusión). Antes, `8473b40`: el "no data" de Check
  a token toma el mínimo en riesgo de `km.json`.
- **Siguiente**: push (lo hace Alejandro).
- Borde de 1 h medido: censurar en C + 1 en vez de C cambia S en ≤ 0,13 pp.
- `npm test` 236 de 236; web 189 de 189. Mutaciones de la tanda: todas detectadas (las que sobrevivieron al principio llevaron a tests nuevos;
  una equivalente en `check.ts`, documentada).

## 12-dic: diagnóstico de los lotes 1 y 2 y cambios antes de publicar (0 llamadas; `data/findings/` sin escribir)

- **Lotes 1 y 2 descargados y derivados** (`data/derived/1`, `data/derived/2`): 67.842 tokens (28.470 + 39.372), 7 `unobserved` (2 por 408
  en el lote 1, 5 por 404 de destino en el lote 2).
- **Pool compartido** (decisión: opción a): `publish.ts` admite un pool en dos tokens solo si es el pool extra de su token base y la
  curva o el destino del otro token del estudio, y lo publica en `meta.params.shared_pools`. Hay 1: `8r98…` (`TENDIES / NUG`, 7xJy y EwT5).
- **Señales**: columnas principales S_con / S_sin (`km_at_risk`) y sentido del efecto (O − E; en pump-fun, `diff_S`); precisión y
  recall pasan a secundarias, con "complete cases, k censored excluded" (`excluded_censored`). Nota de método en signals-plan (decisión 11).
  No cambia ningún test: 7 de 12 se mantienen.
- **`by_lote`** en `signals.json`: las 12 señales por lote y en la unión (descriptivo, fuera de m), con su tabla en Métodos y el punto
  de Limitations sobre la inestabilidad entre cohortes.
- **KM en la web**: un punto retenido dice "fewer than 30 at risk (k of n) · d died, c left follow-up before h" (MIN_AT_RISK sin cambios).
- **Censo unido** (68.613 mints) en chain.md, F1 y signals-plan; **F2**: reservas imposibles de CoinGecko y el destino de meteora-dbc
  como polvo.
- **Cruce de curvas** (`effect.crosses`): primera hora en (landmark, horizonte] en que S_con − S_sin cambia de signo, solo con ≥ 30 en
  riesgo en los dos grupos; P1 no cruza nunca. Salen 2 de 12: vol_h0_high@meteora-dbc (+39 h) y vol_h0_high@bags-fm (+8 h). La web lo
  dice en la celda del efecto, con la fuente (log-rank o page bootstrap ΔS).
- **Motivos de `excluded_before_testing`** de transfer_hook y mint/freeze: la decisión (6-dic, censo del 4-dic: 56 hooks, 0 activas) y la
  unión (186 y 19 de 68.613), contados desde los ficheros. **Nota de `by_lote`**: vol_h0_high usa la mediana de cada lote.
- **`data/findings/` publicado por primera vez** (commit `d7bb249`): `publish.ts --lotes 1,2 --write` sobre `164a70d`, árbol limpio,
  0 llamadas. km 67.842 tokens · naive 67.510 · signals 12 tests y 7 se mantienen (cruces: vol_h0_high@meteora-dbc +39 h,
  vol_h0_high@bags-fm +8 h) · chain 68.613 mints · 1 pool compartido. `meta.params.code` = commit con `dirty: false` en los 4.
  El primer intento lo paró gitleaks (`generic-api-key` en `base_token`/`other_token`, que son mints públicos): renombrados a
  `base_mint`/`other_mint`, sin tocar el escáner ni usar `--no-verify`.
- **Web**: p < 0.0001 se muestra "< 0.0001" en las dos tablas (un solo formateador); Precision / recall en una columna (15 columnas);
  "Why discarded" después de precision / recall, y 2nd horizon y Period al final. A 375 px: la barra de navegación parte línea y el
  texto de las celdas `.wrap` ya no desborda las tarjetas (la causa era el `nowrap` heredado de `td.num`, no el `thead` oculto).
  Test de layout real con Chromium headless por CDP (`web/tests/browser.ts`, sin dependencias nuevas; se salta sin binario, o
  `CHROME_BIN`).
- **Medidas finales**: a 1280 px la página no desborda; las tablas de señales (1.287 y 1.262 px en 1.158) dejan fuera, con scroll,
  Period y parte de 2nd horizon (aceptado). A 375 px no desborda nada (página, tarjetas ni barra).
- **Siguiente**: push (lo hace Alejandro), revisar F2 y las cifras del censo en F1 (pendientes de revisión).
- `npm test` **230 de 230**; web **171 de 171**. Mutaciones del cruce 8 + 5 (web), motivos 8, nota 2: todas detectadas. Mutaciones: 5 + 1 (pool), 8 (señales), 6 + 2 (tabla web), 5 (KM web), 6 (`by_lote`),
  6 (Métodos), todas detectadas tras añadir los tests que faltaban.

## 11-dic: robustez de la descarga nocturna (0 llamadas)

**Lote 1 (cohorte 12-02): sin terminar al cerrar la sesión.** Se cayó varias veces:
- 08:08Z y 08:11Z: 4 respuestas 500 seguidas a una petición (esperas de 1, 2 y 4 s) → exit 1 → el supervisor para (`logs/night-1-2026121*.log`).
- Bucle manual (`logs/night-1-loop.log`): el proceso murió hacia las 08:58Z (bloque 188/570, sin línea de error) por una actualización de
  Windows, y dejó `data/raw/pipeline/.lock` con un pid muerto. Los 150 relanzamientos siguientes fallaron por el candado hasta las 14:04Z.
- Relanzado a las 14:25Z (pid 4415) con el código anterior a estos cambios. Volvió a caer: `ohlcv/hour … failed after 3 retries (last status 0)`.
  Según Alejandro, el ledger tiene 32 status 0 y 2 status 408. **Estado actual del lote: comprobar mañana** (pendientes = 0 con el dry-run).

Cambios, con tests y mutaciones; ninguno afecta a las cifras:
- `cg.ts`: **5xx, 408 y errores de red (status 0)** → 5 intentos con esperas de 2 · 15 · 60 · 120 s (±20 %, `Retry-After` si es mayor) y un
  contador compartido. Si se agotan, `ServerErrorStopError`. El 429 sigue igual (1 · 2 · 4 s; exit 3). Cada intento es una línea del ledger.
- `run.ts`/`runner.ts`: **exit 5** (`server_error`). `run-lote.sh` lo trata como el 3: espera 10 min y reanuda, hasta 6 veces (contador propio).
  El 1 y el 2 siguen parando.
- **Candado huérfano:** `run.ts` libera el `.lock` de un pid muerto y lo escribe en el log (`stale lock from pid X released`); con el pid vivo
  falla como antes. Lo hace bajo un guard atómico (`.lock.reclaim`). Los demás scripts siguen exigiendo borrarlo a mano.
- Runbook: pausar Windows Update es obligatorio, lanzar siempre desde Windows Terminal (nunca desde Antigravity), comprobar a los 2 min
  que avanza, y tabla de códigos de salida.
- Commits: `d51cc92`, `b47232f`, `a12baf6`, `7f00a61`, `d894a64` (sin push).

**Pendiente para mañana:**
- Terminar el lote 1 con `scripts/night/run-lote.sh 1 --cohort 12-02` (ya usa el código nuevo) y hacer la comprobación final a mano:
  `morning-check.sh 1` leería el `.status` viejo de las 08:11Z (exit 1). Comandos propuestos en la conversación del 11-dic: línea
  `run 1: done`, dry-run con `"pending":0` y grep de secretos (solo recuentos) sobre `logs/night-1-*.log`. Opción a decidir: `--log` en `morning-check.sh`.
- `npm test`: **214 de 215**. Falla `signals-out` ("chain on the real census…") porque existe `census-2026-12-11.jsonl` pero
  `census-union.summary.json` es del 7-dic. Falta `node --import tsx scripts/rpc/census-analyze.ts` (0 llamadas). Ya fallaba antes de estos cambios.

## 9-dic: lectura 2 de estabilidad (40 llamadas de `stability`)

Hecha el 9-dic a las 18:50Z (estaba prevista para el 8). Detalle: `docs/spike.md` § h, Lectura 2. Fichero:
`data/raw/spike/h/stability-2026-12-03T18-10-40-477Z-vs-2026-12-09T18-50-13-036Z.json`.
- [medido] Frente al día 0: **0 velas retroactivas, 0 cambiadas y 0 desaparecidas** en los 40 pools. Pools de ~168 a ~209 h en la lectura
  (todos pasados la poda de ~7 d); las 60 velas comparadas habían acabado hace ~158–208 h.
- [medido] `death_changed_same_window` = **0**. Con su propia ventana cambian 29 de 40, y los 29 son censuras que se resuelven al tener más
  horas (24 censurados y 5 `no_info` pasan a muertos, mismo h\*). Día 0: 11 muertos, 24 censurados, 5 `no_info`; lectura 2: 40 muertos.
- [medido] `new_after_A`: **4 velas en 2 pools** (pump-fun `AWMTAB5E…`, 3 el 5-dic; stonkfun `5Vot6pXa…`, 1 el 4-dic).
- [inferido] Regla de tres: 0 de 40 → **≤ 7,5 % de pools afectados** (95 %). No pide margen: **margen provisional = 0**, a decidir por
  Alejandro tras la lectura 3 (11-dic).
- `stability`: 60 de 300 usadas.

## 9-dic: README, web y etiquetas en inglés (0 llamadas; sin push)

- **README** en inglés, con marcas TODO(12-dic) donde faltan cifras de los lotes 1 y 2. Debajo de la línea de independencia, una nota: las
  notas de `docs/` están en español y `docs/FINDINGS.md` irá en inglés.
- **Web, maquetación:**
  - espacio duro entre cifra y unidad ("24 h") y comillas tipográficas en el “alive” de la reserva;
  - el eje de la KM ya no oculta la marca de 7 d;
  - todas las tablas usan `table.stackable`: caben a 1280 px y bajo 720 px son tarjetas con `data-label`;
  - las señales van agrupadas por señal; "not testable" se ve como "43 with · 7 without", con una nota cuyo mínimo sale de `min_group`;
  - la tabla de cadena usa "k (x.x%)" en todas las columnas de recuento, y hay una sola línea "Source: Solana RPC (Helius)".
  - [medido] Detector Playwright (scratchpad): 0 desbordes, 0 solapes de marcas y 0 tablas con scroll en las 6 páginas, a 375 y a 1280 px,
    con `run/test` y con los fixtures. Capturas guardadas en local, fuera del repo (las de señales, con el sufijo -v2).
- **Texto visible en inglés:**
  - `naiveLabel` da "Batch N"; los conjuntos son "curve reserve" / "curve + destination reserve";
  - `test` es "Test sample, Dec 6 (50 per launchpad, not the study)" y `rehearsal` "Night-kit rehearsal (not the study)";
  - el enlace es "All batches →". El campo interno `lote` no cambia.
  - Test nuevo, `web/tests/english-ui.test.tsx`: falla si aparece una palabra en español en las 6 páginas.
  - `data/derived/{test,rehearsal}` regenerados con derive y derive-signals (0 llamadas): solo cambian textos y campos de esquema que faltaban
    (`lote`, `reserve`, `download` en naive y la nota de prueba en chain). **Ninguna cifra cambia**; `sampling_fraction` cambia en el
    17.º dígito (redondeo).
- **Overview:** si falta el horizonte de la KM, el título dice "Dead in the first hours". "no data" ya no aparece en ningún título.
- **`/api/check`:**
  - con `CHECK_ENABLED` sin definir, POST da **503** `{"error":"disabled","message":"The live check is disabled."}` antes de leer la clave
    o de crear el cliente de CoinGecko o el store (test con espías);
  - [medido en `next dev`] GET (con o sin `?mint=`) da **405**, con el cuerpo vacío.

## 7–8-dic: kit de noche y Overview (0 llamadas)

- **Overview**: enseña el conjunto de naive del lote 1 (reserva de la curva), que busca por sus campos `lote` y `reserve`, con su rango de
  descarga y el enlace "All lotes →" (desde el 9-dic, "All batches →"). Si no hay lote 1: "no data".
- **`run.ts --dry-run`** imprime una línea `plan-json:`; con `--check-budget`, sale con 4 si las pendientes (escenario alto) no caben.
- **`scripts/night/run-lote.sh`** (preflight, supervisor con `setsid` + `nohup`, reintentos tras un 429, `.status`, comprobación de secretos en el log
  sin ficheros temporales ni claves en argv) y **`scripts/night/morning-check.sh`** (OK/FALLO). Tests con un `run.ts` simulado, en `tests/night.test.ts`.
- **`docs/night-runbook.md`**: checklist de Windows, noche del 10 (lote 1), día y noche del 11 (lectura 3 desde las 13:00Z → captura 4
  → censo → población del lote 2 → lote 2) y qué hacer por la mañana.
- **Lote `rehearsal`** (ensayo del kit): `test` y `rehearsal` están en `NOT_STUDY_LOTES` (derive.ts); llevan la nota de muestra de prueba y
  `publish.ts` los rechaza. Población generada (cohorte 12-02, 0 llamadas). Propuesta: `--limit 2` → dry-run de **30–32 llamadas** (12 tokens,
  1 bloque). **No se ha lanzado**: lo lanza Alejandro.
- [medido] Dry-run del lote 1 (8-dic): **73.385–76.869 llamadas**, ~3 h a 420 RPM; quedan 227.777 de 230.000.
- `run/2` no tiene `run-rows.jsonl`: la población del lote 2 se rehace el 11 con las cohortes 12-04, 12-07 y 12-11.

**Siguiente (por orden):**
1. ~~Lectura 2 de estabilidad~~: hecha el 9-dic (ver arriba).
2. Ensayo: `scripts/night/run-lote.sh rehearsal --cohort 12-02 --limit 2` y `morning-check.sh rehearsal`.
3. Noche del 10: lote 1, según el runbook.

## 7-dic: `publish.ts` (0 llamadas; `data/findings/` sin escribir)

- `scripts/pipeline/publish.ts --lotes <a,b>`: junta los lotes derivados recalculando **sobre las filas unidas** (buildKm, buildSignals,
  buildChain); naive.json con un conjunto por lote y su rango de descarga; megafilter por edad copiado una vez con su T0. Dry-run por
  defecto; `--write` exige árbol limpio (`meta.params.code`). Falla con: mint o pool repetido, cohorte en dos lotes, `test` con otro lote,
  token del piloto (mint o pool), regla distinta, fracciones de pump-fun > 10 %, token en KM sin censo. Tests a–f en `tests/publish.test.ts`.
- `sampling_fraction` de pump-fun = n / Σ peso (fracción conjunta); la KM sigue sin ponderar.
- [medido] Pruebas con datos reales (scratchpad, commit 7e92bbf):
  - 6.1 `--lotes test`: km, signals, chain y las celdas de naive iguales a `data/derived/test` (la fracción difiere en 7·10⁻¹⁸, redondeo).
  - 6.2 `test,test` y dos copias de `test`: fallan (300 mints duplicados); `test` con otro lote: falla.
  - 6.3 `test` partido en dos pseudolotes (pump-fun + meteora-dbc / el resto, con otra etiqueta de cohorte): km, signals y chain idénticos a 6.1.
  - 6.4 poblaciones: 1 ∩ 2 = 0 mints, `all` = 1 ∪ 2, 0 pilotos, fracciones 0,037184 / 0,037490 (0,82 %), 28.470 de 28.470 y 10.467 de 10.467 en el censo;
    los 300 de `test` están en el lote 1.
- Pendiente: la Overview muestra solo el primer conjunto de naive (con su lote y su descarga); con dos lotes hay que decidir qué enseña.

## Hecho hoy (día 5, 6-dic; 886 llamadas de CoinGecko, 0 de Helius)

- **Prueba de punta a punta (run/test)**: 50 tokens por launchpad de la cohorte 12-02 (pilotos excluidos), 884 llamadas de `pipeline`
  (tokenpools 411 · ohlcv 431 · graduation 12 · tokeninfo 30) + 2 de `/key` (spike/meta). H-TM rechazada: `tokens/{mint}/pools` para
  todos (`docs/pipeline-plan.md` § H-TM). Topes nuevos: pipeline 230.000 (tokenpools 85.000 · graduation 3.000 · ohlcv 135.000);
  limiter a 450 RPM con 4 llamadas en paralelo.
- **Etapas 4–6 sin red** (`scripts/pipeline/derive.ts --lote test` → `data/derived/test/`, fuera del repo): series, `deathOf`, KM
  (Greenwood; bootstrap por página en pump-fun; IC binomial exacto donde Greenwood no está definido) y la matriz "obvia frente a
  correcta". `km.json` lleva X = $10 (principal) y X = $100 (sensibilidad); el umbral X es un parámetro de `deathOf`. Regresión del
  piloto: 0 diferencias. [medido] run/test: 295 muertos, 5 censurados; los 30 horizontes de KM, "sin dato" (50 por launchpad).
- **F4 (pendiente de revisión)**: reviviscencias 1 de 186 (piloto) y 0 de 295 (run/test) frente a 40 de 50 en la cola de 30 d de
  megafilter (`docs/FINDINGS.md`; `scripts/pipeline/revivals.ts`).
- **Plan de señales aprobado con decisiones** (`docs/signals-plan.md`, decisiones 1–11): m = 12 (S1 token2022 ×3, S2 transfer_fee ×3,
  Q1 vol_h0_high ×6), umbral 0,05/12; S3 y Q2 fuera antes de ver los datos reales; las descartadas de antemano van a la metodología
  y no cuentan en m. Los pares no testables no publican p. `derive` falla si las fracciones de pump-fun difieren > 10 %.
- **`signals.json` y `chain.json`** (`scripts/pipeline/derive-signals.ts --lote test`, 0 llamadas), validados con el esquema de la web.
  En run/test los 12 pares salen "no testable" (< 30 por grupo), como se esperaba. `chain.json` cuadra con el resumen del censo en las
  6 launchpads. `census.ts` ahora solo pide los mints que no están en ningún `census-*.jsonl` (`plan` hoy: 0 que pedir).
- `data/derived/` fuera del repo (`.gitignore`).
- **"Check a token"** (`/check` + `/api/check`, `docs/check-plan.md`), con 0 llamadas reales:
  - Reutiliza las funciones del pipeline. Repitiendo las respuestas guardadas de run/test, da el mismo estado, T, h\* y "activo ahora" en los 300 tokens.
  - Límites en Upstash Redis por REST, sin dependencias nuevas y fail-closed. Apagado por defecto (`CHECK_ENABLED`).
  - **Se despliega en Vercel después del lote 2 (12–13 dic).**

## Hecho el día 4 (5-dic; 160 llamadas de CoinGecko, 0 de Helius)

- **Sonda de indexación reciente, relectura** (spike.md § h; 10 llamadas de `stability`, 18:57Z): [medido] **sin indexación tardía**.
  0 velas nuevas en horas ya terminadas el día 0, 0 en la hora que estaba en curso, 0 cambiadas y 0 desaparecidas en los 10 pools.
  Solo hay 1 vela nueva posterior al día 0 (actividad normal). n = 10: la cota al 95 % es de ~30 % de pools afectados. No cubre el plazo de ~7 d.
- **Corrección de la lectura 1** (spike.md § h; sin red): con la regla de censura vigente, `deathOf` cambia en **27 de 40**, no en 29
  (22 de censurado a muerto y 5 de `no_info` a muerto). Recortando a la ventana del día 0 sigue en 0 de 40.
- **Obvia frente a correcta (b)** (`docs/naive.md`; 150 llamadas de `naive`):
  - [medido] Megafilter, ventana de 24 h a 1 · 7 · 14 · 30 d: pump-fun **39.509 · 4.553 · 559 · 216**; meteora-dbc **1.990 · 51 · 119 · 2**
    (no monótona).
  - [medido] Cola de 30 d, **pump-fun (99 de 100 sorteados)**: por reserva, 95, 91 y 83 de 99 vivos (> $0, ≥ $100 y ≥ $1.000). Volumen 24 h > 0:
    24 de 99. Mediana de reserva de las curvas: $1.502 (una nueva tiene ~$1.600). Con OHLCV (n = 50): **muertos por la regla 50 de 50 ·
    con reviviscencias 40 · activos ahora 11**.
  - (a) diseño de la matriz de confusión para la descarga final: `naive.md` § a, y es requisito en `CLAUDE.md` § Alcance.
- **Decisiones (Alejandro)**: el resultado de 30 d se etiqueta como pump-fun. **"Activo ahora" se publica siempre junto a la regla**, en la
  misma tabla y con las reviviscencias (`CLAUDE.md` § Alcance).
- **`docs/FINDINGS.md`, F2** "La forma obvia frente a la forma correcta" (pendiente de revisión).

## Hecho el día 3 (4-dic)

- **Estabilidad del OHLCV, lectura 1** (spike.md § h): [medido] entre el día 0 (3-dic) y la lectura 1 (4-dic) hay **0 velas retroactivas,
  0 cambiadas, 0 desaparecidas y 0 nuevas** en los 40 pools; velas de 13 a 87 h. Con la ventana del día 0, `deathOf` cambia en 0 de 40
  (cambia en 27 de 40 solo porque se completa la ventana de 48 h; corregido el día 4, antes decía 29 con la regla de censura anterior). **Margen de censura provisional = 0**; se revisa con la lectura 2.
- **Scopes de presupuesto**: el pipeline queda separado del spike. Las lecturas 2 y 3 de estabilidad van en `pipeline`/`stability`.
- **Alcance alineado con el listing** (`CLAUDE.md` § Alcance): pieza central "obvia frente a correcta", página "comprobar un token"
  y el 30 d explicado como hallazgo.
- **Captura 2** (spike.md § snapshot → Captura 2; 546 llamadas):
  - [medido] pump-fun: 147 de 3.921 páginas (3,7490 %, frente a 3,7484 % en la captura 1), con el sorteo guardado antes de pedir.
    Las 6 cifras por launchpad: pump-fun 2.827 (muestra) · meteora-dbc 3.750 · raydium-launchlab 865 · letsbonk-fun 192 · stonkfun 2.505 · bags-fm 328.
  - [medido] 23 solapes con la captura 1, todos en el margen de 5 min, y 0 pools del margen que faltasen en la captura 1.
    120 duplicados dentro de la captura (113 en pump-fun, todos entre páginas sorteadas a 1–2 de distancia).
  - [medido] El ritmo cambia mucho: letsbonk-fun pasa de 39,6 a 4,1 pools/h y stonkfun de 12,6 a 53,8.
  - [medido] El reloj del sistema retrocede a veces (hasta ~118 ms): el orden de los raw es su número de secuencia, no su nombre.
- **Sonda de indexación reciente** (spike.md § h): 5 pools de pump-fun y 5 del resto, creados en las 2 h anteriores, en
  `data/raw/pipeline/stability/recent-pools.json`. Día 0 (18:37Z): 10 de 10 con 200; 1 vela en 8 pools y 2 en 2.
- **Test intermitente arreglado**: era `concurrency: 10 simultaneous calls are spaced 200 ms apart (real timers)`.
  [medido] Con 8 procesos quemando CPU fallaba en 9 de 20 pasadas (separación de 190,7–194,5 ms): un temporizador que se despierta
  tarde acorta la separación siguiente. Ahora usa reloj simulado y exige 200 ms exactos; pasa 20 de 20 con carga y 20 de 20 sin carga.
- **Cliente de Helius** y primera llamada real: [medido] el mint de pump-fun del piloto `9RHKKDWW…pump` es **Token-2022** (extensiones
  `metadataPointer` y `tokenMetadata`), con mint y freeze authority `null`, supply 1.000.000.000.000.000 y 6 decimales. No está en la
  muestra f, así que no hay dato de CoinGecko con el que compararlo.
- **Decisión**: se registran el programa del mint y las extensiones de Token-2022 (`CLAUDE.md` § Contraste con la cadena).

**Tarde (sin red salvo el censo):**
- **Censo on-chain** (`docs/chain.md`; 398 llamadas de `contrast`): 39.708 mints de las capturas 1 y 2 (piloto incluido), slots 477491024–477491440.
  - [medido] Mint o freeze authority activas: **0** en todos los launchpads. Token-2022: 81,7 % del total (pump-fun 99,2 %, stonkfun 100 %,
    meteora-dbc 87,9 %, raydium-launchlab 35,3 %, letsbonk-fun 0,45 %, bags-fm 0 %).
  - [medido] `transferFeeConfig` con comisión > 0: stonkfun 3.934 de 4.825 (81,5 %), raydium-launchlab 295 (6,8 %), meteora-dbc 252 (1,6 %).
    `transferHook`: 56, todos en meteora-dbc. `permanentDelegate`, `mintCloseAuthority` y `defaultAccountState`: 0.
  - [medido] Contraste (b) en la muestra f: los 120 tokens tienen mint y freeze revocadas on-chain, **incluidos los 41 que CoinGecko da como null**.
- **`docs/FINDINGS.md`, F1**: comisiones de transferencia de Token-2022 (pendiente de revisión; lista "Por verificar").
- **Supervivencia**: KM, log-rank, landmark y señales, con tests sintéticos de respuesta conocida (ver "Qué funciona").
- **Cambio de censura (decisión de Alejandro)**: la prueba de humo de KM sobre el piloto mostró que censurar en lastObservedHour + 1
  inflaba la supervivencia (letsbonk-fun daba S(24 h) = 98 % con 49 de 50 censurados), porque la muerte se fecha hacia atrás.
  Ahora se censura en **T = h\***, y h\* = −1 sin 48 h observadas es **`no_info`** (fuera de KM, contado aparte).
  [medido] En el piloto, los 190 muertos no cambian (ni T ni reviviscencias); de los 110 censurados, 104 siguen censurados (en T = h\*)
  y 6 pasan a `no_info` (`pilot.md` § Recálculo y § Prueba de humo).

## Pipeline de ejecución (5-dic, tarde; 0 llamadas)

- **Hecho:**
  - `run.ts` ejecuta las etapas 1 → 1b → 2 (`tm`/`tp`/`both`) → 3 (+ 3b) por bloques de 50, con checkpoints. Antes del OHLCV vuelve a
    pedir `pools/multi` si tiene más de 1 h, fija la selección del lote en `run-rows.jsonl`, para con Ctrl+C y su `--dry-run` no crea el cliente.
  - `htm-compare.ts` aplica la regla de H-TM (estricta con ≥ 10 tokens con volumen; si no, cota: regla del tres o Clopper-Pearson) y mide `o`.
  - `include_inactive_source=true` en los dos endpoints de pools del token.
  - 111 tests pasan, y las mutaciones las detectan todas salvo una equivalente.
- **Dry-runs** (sin llamadas; estimaciones con las tasas de graduación de spike.md § e):
  - prueba de mañana: 300 tokens, **723–783 llamadas**;
  - lote 1 (12-02, `tm`): 28.470 tokens, **40.970–46.664 llamadas, 2,3–2,6 h a 300 RPM** (5,3–6,0 h en serie).
- **Total de mañana:** ~850–950 llamadas (tope 1.500). Comandos en el resumen de la sesión del 5-dic. Pendiente según el resultado:
  - modo R1 (`tp` solo para graduados + auditoría del 5 %), si se rechaza H-TM;
  - tamaño por launchpad de la muestra de token info del lote 1.

## Qué falta

**Siguiente:**
- Revisión de Alejandro: F3 y F4 (pendientes).
- ~~Captura 3~~ (hecha el 7-dic, 11.992 pools) y su censo (hecho el 7-dic). ~~Lectura 2~~ (hecha el 9-dic: 0 retroactivas, 0 cambiadas, 0 desaparecidas en 40).
- Página "comprobar un token" y web completa con datos de prueba.

**Calendario**

| Día | Qué |
|---|---|
| 4 (hecho) | estabilidad (lectura 1), scopes, captura 2, sonda reciente, Helius, **censo on-chain, F1, KM/log-rank/landmark/señales, censura en h\*** |
| 5 (hecho) | relectura de la sonda, corrección de la lectura 1 (27 de 40), **"obvia frente a correcta" (b) y diseño de (a)**, F2 |
| 6 (hecho) | **prueba pequeña del pipeline** (≤ 1.500 llamadas de `pipeline`): `/key`, hipótesis H-TM (`tokens/multi`), 50 tokens por launchpad de punta a punta (mide `o` y las llamadas por minuto en paralelo). Plan: `docs/pipeline-plan.md` |
| 7–8 | pipeline completo y reanudable, topes definitivos en `budget.ts` tras la prueba, **captura 3 + lectura 2 (8-dic)** y "comprobar un token" |
| 9–10 | web completa; **noche del 10: descarga final, lote 1 (cohorte 12-02)** |
| 11–12 | **captura 4 + lectura 3 (11-dic)**, después **descarga final, lote 2 (12-04 + capturas 3 y 4)** y análisis |
| 12–13 | **despliegue en Vercel después del lote 2** (variables: ver `docs/check-plan.md` § Decisiones) |
| 13–14 | README, vídeo y entrega |

**Descarga final en dos lotes** (`docs/pipeline-plan.md` § g). Lote 1, la noche del 10: cohorte 12-02. Lote 2, la noche del 11:
12-04 (pasa al lote 2 para ganar un día de seguimiento hacia los 7 d) + capturas 3 y 4. [inferido] ~3,0 h y ~4,9 h a 300 RPM con R1
(3 llamadas en paralelo); en serie (113–149 RPM medidos) más del doble. **Cada token se censura en su propia descarga**
(lastObservedHour = hora de su descarga − margen).

**Después:**
- **Captura 3 el 8-dic (con la lectura 2) y captura 4 el 11-dic (antes del lote 2 de la descarga final).** Motivo: los pools creados
  **después** de la captura 2 (4-dic 18:30Z) empiezan a podarse de megafilter hacia el 11-dic (~7 días). Los de la captura 1 ya están
  guardados. `capture-cohorts.ts run <día> <capturas anteriores, separadas por comas>`.
- **Lectura 3 de estabilidad** (la 2 se hizo el 9-dic): `dfh-fetch.ts h pipeline`. Quedan 240 de `stability`; la lectura 3 necesita 40.
- **¿Empieza la poda por inactividad antes de los 7 días?** Si es así, las cohortes más antiguas estarían sesgadas al alza.
- **Contraste (c)**: top holders de CoinGecko frente a `getTokenLargestAccounts`.
- **Análisis final**: pedir también `/tokens/{mint}/pools`, excluir los 300 tokens del piloto y usar `deathOf` con el margen que se fije.
- **Señales de P1** (launchpad, metadatos, programa y extensiones del mint) **y de P2** (primera hora): definir qué se captura, sin nada posterior a +1 h.
- **letsbonk-fun**: solo hay cohortes desde 2026-12-01T15:00Z, y su ritmo ha caído a ~4 pools/h.

## Pulido visual (12–13 dic, con datos reales)

- Espacio irrompible entre cifra y unidad en los formateadores (`48 h`, `> $0`, `7 d`).
- Comillas del h2 "Alive" en `/obvious-vs-correct`: salen como ”Alive”.
- La matriz de reserva frente a actividad se corta a 1440 px: valorar columnas más cortas.
- La marca "7 d" del eje de KM se oculta a 390 px.
- Decidir si se fuerza el tema oscuro o se sigue la preferencia del sistema (ahora: sistema).

## Cifras clave y su fuente

| Cifra | Fuente |
|---|---|
| [medido] Launchpads activos: pump-fun, meteora-dbc, raydium-launchlab, letsbonk-fun, stonkfun, bags-fm | spike.md § a |
| [medido/inferido] Megafilter tiene la lista completa solo ~7 días | spike.md § b |
| [medido] Pools podados siguen respondiendo 200 por dirección: Meteora a ~67 d, pump-fun a ~7,7 d (9 de 9) | spike.md § c |
| [medido] El OHLCV puede añadir velas hacia atrás (1 caso) | spike.md § c, recheck |
| [medido] Snapshot: 29.241 pools / 28.770 en el análisis | spike.md § snapshot |
| [medido] Tasa de graduación por launchpad (n = 200 cada uno) | spike.md § e |
| [medido] Mint/freeze authority activas: 0 de 79 con valor | spike.md § f |
| [inferido] 3,09–4,84 llamadas/token; ~90.700 tokens viables en una pasada | spike.md § h |
| [medido] 67 % de los tokens del piloto solo operan ≥ $1 en su hora de creación | pilot.md § Hallazgo previo |
| [medido] Revividos con X = $10, H = 1: 2 de 158 (D = 1), 0 de 127 (D = 2) | pilot.md § d |
| [medido] Regla vigente sobre el piloto: 37 de 300 muertos en T = 0; 104 censurados (en T = h\*) y 6 `no_info`; 1 de 186 reviviscencias | pilot.md § Recálculo |
| [medido] Censo, unión del 4-dic, el 7-dic y el 11-dic: 68.613 mints, 19 con mint authority activa (0,03 %; todos de meteora-dbc, censo del 11-dic; freeze 0), 81,9 % Token-2022; comisión > 0 en 6.293 (9,2 %; stonkfun 79,8 %, raydium-launchlab 4,8 %, meteora-dbc 1,5 %); `transferHook` en 186, todos de meteora-dbc (0,67 % de ese launchpad) | chain.md; FINDINGS F1; `census-union.summary.json` |
| [medido] Contraste (b): 120 de 120 revocadas on-chain, incluidos los 41 null de CoinGecko | chain.md § Contraste (b) |
| [medido] Estabilidad, lectura 1: 0 velas retroactivas/cambiadas/desaparecidas en 40 pools (velas de 13–87 h) | spike.md § h, Lectura 1 |
| [medido] Captura 2: 10.467 pools; pump-fun 147 de 3.921 páginas (3,7490 %) | spike.md § snapshot, Captura 2 |
| [medido] Sonda reciente, relectura: 0 velas retroactivas/cambiadas en 10 pools | spike.md § h, Sonda |
| [medido] Lectura 1 con la regla vigente: `deathOf` cambia en 27 de 40 (0 de 40 en la misma ventana) | spike.md § h, Lectura 1 |
| [medido] Megafilter por edad (1 · 7 · 14 · 30 d): pump-fun 39.509 · 4.553 · 559 · 216; meteora-dbc 1.990 · 51 · 119 · 2 | naive.md § b; `naive-counts.json` |
| [medido] Cola de 30 d, pump-fun: reserva > $0 en 95 de 99; regla 0 de 50 vivos · reviviscencias 40 · activos ahora 11 | naive.md § b; `naive-summary.json` |
| [medido] Mint de pump-fun del piloto en Token-2022 con `metadataPointer` y `tokenMetadata` (n = 1) | `data/raw/rpc/meta/2026-12-04T19-12-32-475Z_0001` |

## Llamadas gastadas

| Ledger | Total | Detalle | Estados |
|---|---|---|---|
| spike (`data/raw/spike/ledger.jsonl`) | **2.651 de 3.000** | meta 5 · a 2 · b 193 · g 73 · c 148 · snap 1.525 · d 90 · e 34 · f 120 · h 80 · pilot 381 | 2.650 × 200, 1 × 400 |
| pipeline (`data/raw/pipeline/ledger.jsonl`) | **1.600 de 230.000** | capture 546 · stability 20 · naive 150 · tokenpools 411 · ohlcv 431 · graduation 12 · tokeninfo 30 | 1.600 × 200 |
| rpc (`data/raw/rpc/ledger.jsonl`) | **399 de 5.000** | contrast 398 de 3.000 · meta 1 de 50 | 399 × 200 |

- Día 5 (6-dic): pipeline 884 (run/test), spike 2 (`/key`), rpc 0. Ningún 401/403/429.
- Día 4: pipeline 160 (stability 10, naive 150), spike 0 y rpc 0. Día 3: spike 40 (`h`, lectura 1), pipeline 556 y rpc 399. Ningún 401/403/429. La tarea de supervivencia y el cambio de censura no gastan llamadas.
- `/key` se leyó el 6-dic (2 llamadas, en `data/raw/spike/`); la lectura anterior (2026-12-03T18:10:42Z) daba 497.777 créditos restantes.

## Datos y copia de seguridad

- `data/raw/` (raw del spike, ledger, snapshot, muestras y grabación `demo-20260926.jsonl.gz`) **no está en el repo**: está en `.gitignore`.
- La copia de seguridad de `data/raw` está **fuera del repo** y la gestiona Alejandro.
- El snapshot no se puede regenerar: megafilter ya no lista las direcciones de más de 7 días.
