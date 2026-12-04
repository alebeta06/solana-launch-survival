# STATUS — 2026-12-04 (día 3: estabilidad del OHLCV, lectura 1)

> **Día 3** (detalle en `docs/spike.md` § h → Lectura 1): 40 llamadas de `h`, 40 × 200. [medido] Entre el día 0 y la lectura 1, **0 velas retroactivas, 0 cambiadas, 0 desaparecidas y 0 nuevas** en los 40 pools; con la ventana del día 0, `deathOf` no cambia en ninguno (29 de 40 cambian solo porque se completa la ventana de 48 h). [inferido] El margen todavía no se puede fijar: la lectura solo cubre velas de hasta ~3,6 días y la vela de `H2Lh93nG…` apareció a los ~7. Lecturas 2 (8-dic) y 3 (11-dic) con `dfh-fetch.ts h` + `h-stability-compare.ts`. Ledger: **2.649 de 3.000** (`h` = 80 de 150).
>
> **Presupuesto en scopes** (`feat(client): budget scopes…`):
> - spike: `data/raw/spike/ledger.jsonl`, tope 3.000, sin cambios;
> - pipeline: `data/raw/pipeline/ledger.jsonl`, tope 150.000: capture 6.000 · tokenpools 40.000 · graduation 2.000 · ohlcv 90.000 · tokeninfo 6.000 · naive 1.000 · demo 4.000 · stability 300 · meta 50.
>
> Las lecturas 2 y 3 de estabilidad: `dfh-fetch.ts h pipeline` (pregunta `stability`) y después `h-stability-compare.ts`. 48 tests del cliente y de `deathOf`, 7 de 7 mutaciones detectadas.
>
> **Alcance alineado con el listing** (CLAUDE.md § Alcance): pieza central "obvia frente a correcta", página "comprobar un token" y el 30 d explicado como hallazgo. Margen de censura provisional = 0.
>
> **Calendario**
>
> | Día | Qué |
> |---|---|
> | 4 | estabilidad (lectura 1, hecha), tope (scopes, hecho), captura 2 |
> | 5 | Helius y pipeline de análisis |
> | 6 | esqueleto de la web y "obvia frente a correcta" |
> | 7–8 | pipeline completo, captura 3, lectura 2 y "comprobar un token" |
> | 9–10 | web completa |
> | 11–12 | lectura 3, descarga final y análisis |
> | 13–14 | README, vídeo y entrega |
>
> Lo de abajo es el estado del fin del día 2, sin cambios salvo esta nota.

Detalle y evidencia de cada cifra: `docs/spike.md` y `docs/pilot.md`. Etiquetas: [medido] / [inferido].

## Qué funciona

- **Cliente con presupuesto** `scripts/lib/cg.ts`:
  - autenticación solo por el header;
  - rate limiter de 300 RPM, serializado entre llamadas concurrentes;
  - hasta 3 reintentos con backoff, y cada reintento cuenta como llamada;
  - ledger persistente con reserva atómica de presupuesto;
  - tope total de 3.000 y subpresupuestos por pregunta (`h` = 150 y `pilot` = 600, añadidos hoy);
  - lockfile atómico, la clave tachada en todas las salidas, y `getWithEvidence` (petición exacta + fichero raw).

  22 tests sin red del cliente; las mutaciones las detectan (hoy, también `h: 149` y `pilot: 601`).
- **Regla de muerte cerrada**: función pura `deathOf` en `src/survival/death.ts`. Tiene 19 tests sintéticos con respuesta conocida
  en `tests/death.test.ts`, y 9 de 9 mutaciones detectadas (umbrales, ventana de 23 h, 47 h, hueco, censura, T, hora virtual
  y censura sin +1). **`npm test`: 41 de 41.** Regla vigente en `CLAUDE.md` → "Definición de 'vivo' y diseño de señales (regla vigente)".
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
- **Decisiones de Alejandro sobre "vivo"** (vigentes en `CLAUDE.md`; historial y porqué en `docs/pilot.md` § Decisión):
  - hora sostenida = ≥ $1 y ≥ $10 en h−23..h;
  - hora de creación virtual en h = −1;
  - muerte en T = h\* + 1 si no hay otra hora sostenida en las 48 h siguientes;
  - censura en T = lastObservedHour + 1 si esas 48 h no se han observado;
  - reviviscencias contadas;
  - volumen de todos los pools del token;
  - horizontes 1 h, 6 h, 24 h, 7 d y 14 d; sensibilidad con $100;
  - señales en dos preguntas (P1 y P2);
  - los 300 tokens del piloto, excluidos.
- **Recálculo del piloto con la regla vigente** (sin red, margen = 0; `docs/pilot.md` § Recálculo):
  - **37 de 300 muertos en T = 0** (12,3 %);
  - **muertos con T ≤ 1: 54,3 %** (sobre todos, no es supervivencia);
  - **censurados: 110 (36,7 %)**, sobre todo por falta de observación (letsbonk-fun, 98 %);
  - **reviviscencias: 1 de 186 (0,5 %)**;
  - [inferido] en meteora-dbc (38 % muertos en T = 0) puede estar inflado por no incluir los demás pools del token.

## Qué falta

**Mañana:**
- **Prueba de estabilidad del OHLCV**: volver a descargar el OHLCV hour de los 40 pools de `data/raw/spike/h/ohlcv-stability-pools.json`
  (40 llamadas, `question: "h"`) y compararlo con el día 0 (`h/summary.json` → `ohlcv_baseline`): velas y volúmenes retroactivos.
- **Margen de censura**: fijarlo con el resultado de la prueba de estabilidad (hoy, margen = 0 en el recálculo).
- **Cliente de Helius** para el contraste con la cadena: la URL lleva la clave en la query, así que **nunca** se registra, imprime ni guarda;
  se redacta como la de CoinGecko. Con su presupuesto y sus tests, como `scripts/lib/cg.ts`.
- **Nueva captura de cohortes**: las del snapshot del 2 de diciembre caducan hacia el 9 (megafilter deja de listar los pools de > ~7 días),
  así que hay que capturar las cohortes nuevas antes de que se poden.
  - Presupuesto: el ledger del spike está en 2.609 de 3.000 (quedan 391). La captura del 2 de diciembre costó 1.525 llamadas, así que hará falta ampliar el tope; la decisión es de Alejandro.

**Después:**
- **¿Empieza la poda por inactividad antes de los 7 días?** Si es así, las cohortes más antiguas del snapshot estarían sesgadas al alza.
- **Contraste con RPC**:
  - si alguno de los 41 tokens con mint/freeze `null` tiene autoridad activa;
  - la cobertura del Beta de holders;
  - por qué gradúan al instante bags-fm y meteora-dbc.
- **Análisis final**:
  - pedir también `/tokens/{mint}/pools`;
  - excluir los 300 tokens del piloto;
  - usar `deathOf` con el margen de estabilidad.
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
| [medido] Regla vigente sobre el piloto: 37 de 300 muertos en T = 0; 110 censurados; 1 de 186 reviviscencias | pilot.md § Recálculo |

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
