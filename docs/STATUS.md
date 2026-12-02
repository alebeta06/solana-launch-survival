# STATUS — 2026-12-02 (fin de la sesión del día 1)

Detalle y evidencia de cada cifra: `docs/spike.md`. Etiquetas: [medido] / [inferido].

## Qué funciona

- **Cliente con presupuesto** `scripts/lib/cg.ts`:
  - autenticación solo por el header;
  - rate limiter de 300 RPM, serializado entre llamadas concurrentes;
  - hasta 3 reintentos con backoff, y cada reintento cuenta como llamada;
  - ledger persistente con reserva atómica de presupuesto;
  - tope total de 3.000 y subpresupuestos por pregunta;
  - lockfile atómico, la clave tachada en todas las salidas, y `getWithEvidence` (petición exacta + fichero raw).

  20 tests sin red (`npm test`); las mutaciones del cliente las detectan.
- **Spike respondido**: a (IDs de dex), b (profundidad de megafilter), g (marco muestral) y c (acceso a pools muertos).
- **Snapshot de cohortes** capturado antes de la poda de megafilter, en
  `data/raw/snapshots/cohorts-2026-12-02.jsonl`:
  - 29.241 pools: pump-fun es una muestra de 500 páginas; los otros 5 launchpads están enumerados completos.
  - Regla de análisis: < 7 días en `captured_at` → **28.770 pools**.

## Qué falta

- **Volver a consultar el conjunto B** (`data/raw/spike/c/boundary-pools.json`, 10 pools de pump-fun de ~7 días)
  cuando megafilter ya los haya podado. La fecha la decide Alejandro. Es la prueba que falta para dar por
  viable el seguimiento de pump-fun más allá de 7 días.
- Preguntas del spike **d** (histórico de holders), **e** (detectar la graduación; megafilter no trae
  `launchpad_details`), **f** (coste por token / contraste con RPC) y **h**.
  - **`h` no tiene subpresupuesto en `SUB_BUDGETS`**: hay que añadirlo antes de ejecutarla.
- **Definición de "vivo"** con un umbral de volumen contra el polvo. [medido] Hay pools muertos con operaciones de
  $0,002–0,008 al día semanas después de morir. [inferido] `reserve_in_usd` no indica que un pool de pump-fun esté
  vivo: los pools muertos conservan ~$1.600. Fijarla y documentarla antes de calcular supervivencia.
- **letsbonk-fun**: solo hay cohortes desde 2026-12-01T15:00Z, así que como mucho ~13 días de seguimiento hasta el 14-12.
  Sin resolver por qué ese ID corta en ~1,2 días.
- **Decisión de la ventana** (7 / 14 / 30 días): la toma Alejandro.
  - [inferido] 30 días no es posible: megafilter no tiene cohortes completas más antiguas que ~7 días.
  - Con el snapshot de hoy, la cohorte más antigua (25-11) llegaría a ~19 días el 14-12.
- No hay pipeline de ingesta ni base de datos (todavía no se ha pedido).

## Cifras clave y su fuente

| Cifra | Fuente |
|---|---|
| [medido] Solana tiene 40 dex en `/dexes`. Launchpads activos: pump-fun, meteora-dbc, raydium-launchlab, letsbonk-fun, stonkfun, bags-fm | spike.md § a |
| [medido] Megafilter: 20 pools/página. Pasado el final responde 200 con `data: []`. No documenta tope de páginas | spike.md § b |
| [medido/inferido] Megafilter tiene la lista completa solo **~7 días**; después queda una cola dispersa de supervivientes | spike.md § b y § snapshot (Límites) |
| [medido] pump-fun: 41.429 pools creados entre 24 y 48 h atrás; ~2.000/h | spike.md § b |
| [medido] Al paginar se pierde ~0,3–0,6 % de los pools por empates en el límite entre páginas; ~3,75 % de duplicados en 20 páginas seguidas | spike.md § b y § g |
| [medido] `checks=no_honeypot` en Solana devuelve 0 pools | spike.md § g |
| [medido] Los pools muertos responden 200 por dirección a ~67 días (Meteora DBC/damm-v2) y a ~7 días (pump-fun); ningún 404 | spike.md § c |
| [medido] OHLCV `day` con `limit=1000`: una llamada cubre del lanzamiento a hoy. `hour` necesita paginar con `before_timestamp` | spike.md § c |
| [medido] Snapshot: 29.241 pools en el fichero / 28.770 en el análisis | spike.md § snapshot; `cohorts-2026-12-02.summary.json` |
| [inferido] La caída de pump-fun el 28-11 puede ser ruido del muestreo, porque meteora-dbc no baja ese día | spike.md § snapshot |

## Llamadas gastadas

**Ledger del spike** (`data/raw/spike/ledger.jsonl`): **1.919 de 3.000**:

| Pregunta | Gastadas | Subpresupuesto |
|---|---|---|
| meta | 1 | 10 |
| a | 2 | 10 |
| b | 193 | 400 |
| g | 73 | 300 |
| c | 125 | 150 |
| snap | 1.525 | 1.600 |

- Estados: 1.918 × 200 y 1 × 400. Ningún 401/403/404/429.
- Quedan 1.081 en total: d ≤ 100, e ≤ 100, f ≤ 150 y snap 75. La h aún no tiene subpresupuesto.

**`/key`**: única lectura, 2026-12-02T18:25:21Z, antes del resto del spike:

| Campo | Valor |
|---|---|
| Plan | `"Other"` |
| Límite por minuto | 500 RPM |
| Créditos mensuales | 500.000 |
| Usados / restantes | 0 / 500.000 |

- Hoy no se ha vuelto a consultar, porque esta sesión de cierre no permite llamadas a la API.
- [inferido] Según la doc solo consumen crédito las respuestas 200, así que el consumo mensual debería rondar
  1.918 + lo usado fuera de este repo. Confirmarlo con una llamada `meta` en la próxima sesión.

## Datos y copia de seguridad

- `data/raw/` (raw del spike, ledger, snapshot y grabación `demo-20260926.jsonl.gz`) **no está en el repo**: está en `.gitignore`.
- La copia de seguridad de `data/raw` está **fuera del repo** y la gestiona Alejandro.
- El snapshot no se puede regenerar: megafilter ya no lista las direcciones de más de 7 días.
