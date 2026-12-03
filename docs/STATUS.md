# STATUS — 2026-12-03 (fin de la sesión del día 2, tras el piloto)

Detalle y evidencia de cada cifra: `docs/spike.md` y `docs/pilot.md`. Etiquetas: [medido] / [inferido].

## Qué funciona

- **Cliente con presupuesto** `scripts/lib/cg.ts`:
  - autenticación solo por el header;
  - rate limiter de 300 RPM, serializado entre llamadas concurrentes;
  - hasta 3 reintentos con backoff, y cada reintento cuenta como llamada;
  - ledger persistente con reserva atómica de presupuesto;
  - tope total de 3.000 y subpresupuestos por pregunta (`h` = 150 y `pilot` = 600, añadidos hoy);
  - lockfile atómico, la clave tachada en todas las salidas, y `getWithEvidence` (petición exacta + fichero raw).

  22 tests sin red (`npm test`); las mutaciones del cliente las detectan (hoy, también `h: 149` y `pilot: 601`).
- **Spike respondido**: a, b, g, c (con el recheck del conjunto B), d, e, f y h.
- **Snapshot de cohortes** (día 1): `data/raw/snapshots/cohorts-2026-12-02.jsonl`, 29.241 pools / **28.770** en el análisis (< 7 días en `captured_at`).
- **Muestras del día 2** (sorteadas y guardadas antes de pedirlas): `data/raw/spike/samples-2026-12-03.json` (d ⊂ f ⊂ e, por launchpad) y
  `data/raw/spike/h/ohlcv-stability-pools.json` (40 pools para medir la estabilidad del OHLCV).
- **Piloto de actividad** (`docs/pilot.md`): 300 tokens (50 por launchpad) en `data/raw/pilot/pilot-tokens.json`,
  **excluidos del análisis final**. Scripts en `scripts/pilot/`; resultado en `data/raw/pilot/analysis.json`.
- **Hook pre-commit**: la comprobación literal cubre cualquier `*_KEY`/`*_SECRET`/`*_TOKEN` de `.env` y lo parsea como dotenv 18
  (comillas dobles, simples y backticks; comentario en la misma línea). Probado con 17 casos en un repo desechable.
- `.env.example` incluye `HELIUS_API_KEY=`.

## Hecho hoy

- **Recheck del conjunto B (c)**: 9 de 10 pools de pump-fun ya podados de megafilter a los ~7,7 días **responden 200** en pool y OHLCV, con los mismos datos que ayer.
  - El décimo (`7Fy8K2gb…`) sigue listado. Es el único con actividad después de su primer día. [inferido] La poda podría depender de la inactividad (n = 1).
- **Vela retroactiva** [medido]: `H2Lh93nG…` tenía 0 velas `hour` el 02-12 y el 03-12 tiene 1, la de su hora de creación (26-11 01:00Z, $141,47). El OHLCV puede cambiar hacia atrás días después.
- **Filtro de edad de megafilter** [medido]: acepta fracciones de hora, pero devuelve un rango desplazado 1–2 min respecto a lo pedido.
- **d (holders)**: `holders_chart` da solo el número de holders. Su primer punto llega en ≤ 1 h tras la creación en 24 de 47 tokens. `top_holders` es solo una foto actual, y en 19 de 30 devuelve únicamente la cuenta de la curva. [inferido] La concentración en el lanzamiento no se puede reconstruir hacia atrás con CoinGecko.
- **e (graduación)**: `pools/multi` acepta 50 direcciones por llamada y trae `launchpad_details` en el 100 % de los pools. El destino coincide con `TP` en 10 de 10.
  - Tasas medidas: pump-fun 1,0 % · letsbonk-fun 1,5 % · stonkfun 2,0 % · raydium-launchlab 2,5 % · bags-fm 55,0 % · meteora-dbc 88,5 % (n = 200 cada uno).
  - En bags-fm y meteora-dbc la graduación es casi instantánea, así que no es comparable entre launchpads.
  - `graduation_percentage` de pump-fun: 25 de 200 negativos y 15 de 200 `null`.
- **f (señales)**: mint y freeze authority valen `"no"` o `null`, y **nunca están activas (0 %)**, así que la señal no discrimina en ningún launchpad. `is_honeypot` vale siempre `"unknown"`.
  - `gt_score` y los holders son valores actuales.
  - Redes y web varían entre tokens: [inferido] son candidatas a señal del lanzamiento, pero no tienen fecha.
- **h (coste)**: entre 3,09 (pump-fun) y 4,84 (meteora-dbc) llamadas por token; media 3,84.
  - Con el 70 % de los créditos que quedan este mes: **~90.700 tokens** en una pasada, o ~13.500 con refresco diario del OHLCV.
  - Día 0 de la prueba de estabilidad descargado: 40 de 40 con 200, ninguno vacío.
- **Decisiones de diseño tras el spike** en `CLAUDE.md`:
  - ventanas sin 30 d;
  - cohortes hacia delante y supervivencia por token;
  - graduación con `launchpad_details`;
  - señales descartadas;
  - RPC con Helius.
- **Piloto** (381 llamadas, todas 200):
  - [medido] en 201 de 298 tokens (67 %) la única hora con ≥ $1 es la de creación;
  - mediana del volumen = $0 desde la ventana 1;
  - con X = $10 y H = 1, revividos 2 de 158 (D = 1) y 0 de 127 (D = 2);
  - polvo, 7,2 % de las ventanas (26,7 % en meteora-dbc); precio plano con volumen, 2 de 367.
- **Decisiones de Alejandro sobre "vivo"** (`CLAUDE.md` → "Definición de 'vivo'…", y `docs/pilot.md` § Decisión):
  - hora activa ≥ $1;
  - muerte horaria tras ≥ 48 h con < $10 en cada 24 h (X = $10, H = 1, D = 2); censura si no se han observado esas 48 h;
  - volumen de todos los pools del token;
  - los tokens sin umbral en las primeras 24 h, muertos en t = 0 (y publicados aparte);
  - horizontes 1 h, 6 h, 24 h, 7 d y 14 d; sensibilidad con X = $100;
  - señales en dos preguntas, P1 y P2.

## Qué falta

- **Mañana (Alejandro): volver a descargar el OHLCV hour de los 40 pools** de `data/raw/spike/h/ohlcv-stability-pools.json` y compararlo con el día 0 (`h/summary.json` → `ohlcv_baseline`).
- **¿Empieza la poda por inactividad antes de los 7 días?** Si es así, las cohortes más antiguas del snapshot estarían sesgadas al alza.
- **Contraste con RPC** (CLAUDE.md, punto 3):
  - si alguno de los 41 tokens con mint/freeze `null` tiene autoridad activa;
  - la cobertura del Beta de holders;
  - por qué gradúan al instante bags-fm y meteora-dbc.
- **Margen de estabilidad para la censura**: sale de la prueba de h (falta el día 1).
- **Recalcular sin red con los datos del piloto** las tasas de revividos con la regla horaria decidida (el piloto las midió con ventanas ancladas en la creación).
- **Análisis final**:
  - pedir también `/tokens/{mint}/pools`, porque el volumen incluye todos los pools del token;
  - excluir los 300 tokens del piloto.
- **Señales de P1** (launchpad y metadatos al crear) **y de P2** (primera hora): definir qué se captura y cómo, sin nada posterior a +1 h.
- **letsbonk-fun**: solo hay cohortes desde 2026-12-01T15:00Z.
- No hay pipeline de ingesta ni base de datos (todavía no se ha pedido).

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

## Llamadas gastadas

**Ledger del spike** (`data/raw/spike/ledger.jsonl`): **2.609 de 3.000** (hoy, 690):

| Pregunta | Hoy | Total | Subpresupuesto |
|---|---|---|---|
| meta | 2 | 3 | 10 |
| a | — | 2 | 10 |
| b | — | 193 | 400 |
| g | — | 73 | 300 |
| c | 23 | 148 | 150 |
| snap | — | 1.525 | 1.600 |
| d | 90 | 90 | 100 |
| e | 34 | 34 | 100 |
| f | 120 | 120 | 150 |
| h | 40 | 40 | 150 |
| pilot | 381 | 381 | 600 |

- Estados: 2.608 × 200 y 1 × 400. Ningún 401/403/404/429. Quedan **391** hasta el tope de 3.000.
- **`/key`** (2026-12-03T18:10:42Z): 2.223 usados y 497.777 restantes de 500.000.
  - Frente al ledger es 3 por debajo de las respuestas 200. [inferido] `/key` no cuenta, más 1 crédito sin explicar; puede ser retraso del contador.

## Datos y copia de seguridad

- `data/raw/` (raw del spike, ledger, snapshot, muestras y grabación `demo-20260926.jsonl.gz`) **no está en el repo**: está en `.gitignore`.
- La copia de seguridad de `data/raw` está **fuera del repo** y la gestiona Alejandro.
- El snapshot no se puede regenerar: megafilter ya no lista las direcciones de más de 7 días.
