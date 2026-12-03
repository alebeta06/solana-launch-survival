# STATUS — 2026-12-03 (fin de la sesión del día 2)

Detalle y evidencia de cada cifra: `docs/spike.md`. Etiquetas: [medido] / [inferido].

## Qué funciona

- **Cliente con presupuesto** `scripts/lib/cg.ts`:
  - autenticación solo por el header;
  - rate limiter de 300 RPM, serializado entre llamadas concurrentes;
  - hasta 3 reintentos con backoff, y cada reintento cuenta como llamada;
  - ledger persistente con reserva atómica de presupuesto;
  - tope total de 3.000 y subpresupuestos por pregunta (`h` = 150, añadido hoy);
  - lockfile atómico, la clave tachada en todas las salidas, y `getWithEvidence` (petición exacta + fichero raw).

  21 tests sin red (`npm test`); las mutaciones del cliente las detectan (hoy, también `h: 149`).
- **Spike respondido**: a, b, g, c (con el recheck del conjunto B), d, e, f y h.
- **Snapshot de cohortes** (día 1): `data/raw/snapshots/cohorts-2026-12-02.jsonl`, 29.241 pools / **28.770** en el análisis (< 7 días en `captured_at`).
- **Muestras del día 2** (sorteadas y guardadas antes de pedirlas): `data/raw/spike/samples-2026-12-03.json` (d ⊂ f ⊂ e, por launchpad) y
  `data/raw/spike/h/ohlcv-stability-pools.json` (40 pools para medir la estabilidad del OHLCV).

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

## Qué falta

- **Mañana (Alejandro): volver a descargar el OHLCV hour de los 40 pools** de `data/raw/spike/h/ohlcv-stability-pools.json` y compararlo con el día 0 (`h/summary.json` → `ohlcv_baseline`).
- **¿Empieza la poda por inactividad antes de los 7 días?** Si es así, las cohortes más antiguas del snapshot estarían sesgadas al alza.
- **Contraste con RPC** (CLAUDE.md, punto 3):
  - si alguno de los 41 tokens con mint/freeze `null` tiene autoridad activa;
  - la cobertura del Beta de holders;
  - por qué gradúan al instante bags-fm y meteora-dbc.
- **Definición de "vivo"** con un umbral de volumen contra el polvo (sin fijar). Debe contar con que el OHLCV cambia hacia atrás.
- **Decisión de la ventana** (7 / 14 / 30 días): la toma Alejandro. Con el acceso a pools podados confirmado en pump-fun y Meteora, el seguimiento hasta el 14-12 (~19 días para la cohorte del 25-11) es viable.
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

## Llamadas gastadas

**Ledger del spike** (`data/raw/spike/ledger.jsonl`): **2.228 de 3.000** (hoy, 309):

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

- Estados: 2.227 × 200 y 1 × 400. Ningún 401/403/404/429.
- **`/key`** (2026-12-03T18:10:42Z): 2.223 usados y 497.777 restantes de 500.000.
  - Frente al ledger es 3 por debajo de las respuestas 200. [inferido] `/key` no cuenta, más 1 crédito sin explicar; puede ser retraso del contador.

## Datos y copia de seguridad

- `data/raw/` (raw del spike, ledger, snapshot, muestras y grabación `demo-20260926.jsonl.gz`) **no está en el repo**: está en `.gitignore`.
- La copia de seguridad de `data/raw` está **fuera del repo** y la gestiona Alejandro.
- El snapshot no se puede regenerar: megafilter ya no lista las direcciones de más de 7 días.
