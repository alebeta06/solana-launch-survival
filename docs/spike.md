# Spike — viabilidad de los datos (día 1: a, b, g, c · día 2: recheck de c, d, e, f, h · día 3: h, lectura 1)

a, b y g: ejecutadas el 2026-12-02 entre 18:48 y 18:56 UTC; c: el mismo día entre 19:22 y 19:29 UTC.
Día 2 (2026-12-03, 17:37–17:52 UTC): meta (`/key`) y recheck del conjunto B de c.
Todas las llamadas pasaron por `scripts/lib/cg.ts` (ledger en `data/raw/spike/ledger.jsonl`). Este
documento cubre a, b, g y c (día 1) y d, e, f y h (día 2, más abajo).

**Convenciones**
- **[medido]**: sale directamente de una respuesta guardada. **[inferido]**: es una interpretación
  de lo medido; puede estar equivocada.
- Cada fila cita la petición exacta (path+query, sin auth) y el fichero raw que la sostiene, por su
  prefijo `<carpeta>/<timestamp>_<seq>` relativo a `data/raw/spike/` (único; comprobar con
  `ls data/raw/spike/<prefijo>_*`). Los ficheros raw no se suben al repo (`data/raw/` está en `.gitignore`).
- Abreviatura: `MF(...)` = `/onchain/pools/megafilter?networks=solana&dexes=...&sort=pool_created_at_desc&...&page=N`
  (el orden de los parámetros en la petición real es: networks, dexes, sort, [filtros], page).
- Scripts: `scripts/spike/a-dexes.ts`, `b-megafilter.ts` (log de cada llamada en
  `data/raw/spike/b/results.jsonl`), `b-analyze.ts` y `g-reserve.ts` (sin red), `g-frame.ts`,
  `c-old.ts`, `c-tests.ts`, `c-boundary.ts`, `c-recheck.ts`, `snap-cohorts.ts`, `snap-analyze.ts` (sin red).

**Llamadas gastadas** (ledger): a = 2 · b = 193 · g = 73 · c = 148 · snap = 1.525 · meta = 2 →
**1.943 de 3.000**. Estados: 1.942 × 200 y 1 × 400 (en a). Ningún 401/403/404/429.

**`/key` frente al ledger (día 2)**

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] El 2026-12-03T17:37:19Z, `/key` da `current_total_monthly_calls: 1917` (restantes 498.083 de 500.000). El ledger tenía en ese momento **1.919 líneas** (1.918 × 200 y 1 × 400), así que la diferencia es de −2 créditos frente a las líneas y de −1 frente a las respuestas 200. | `GET /key` → `meta/2026-12-03T17-37-19-474Z_0001`; lectura anterior (0 usados) → `meta/2026-12-02T18-25-21-751Z`. | [inferido] Lo más simple es que no consuman crédito ni `/key` ni la respuesta 400. También puede ser que el contador vaya con retraso. Con una sola lectura no se distingue. |

---

## a. IDs de dex de launchpads en Solana (2 llamadas de 10)

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] La lista completa de dex de Solana tiene **40 IDs y cabe en una página**. Pedir `page=2` devuelve `400 "expected :page in 1..1; got 2"`. | `/onchain/networks/solana/dexes?page=1` → `a/2026-12-02T18-48-04-998Z_0001`. `?page=2` → 400 (sin fichero raw; línea del ledger `ts 2026-12-02T18:48:05.166Z`, status 400, 121 bytes). | — |
| [medido] Existen los IDs `pump-fun`, `meteora-dbc`, `raydium-launchlab`, `boop-fun` (los cuatro que cita el changelog de la doc como launchpads), y además `letsbonk-fun`, `bags-fm`, `moonit`, `moonshot`, `heaven`, `daos-fun`, `virtuals-solana`, `wavebreak`, `token-mill`, `zora`, `clanker-solana`, `printr-v2`, `easya-kickstart`, `stonkfun`, `memefun`, `metadao`. | mismo fichero `a/…_0001`. Changelog: docs.coingecko.com/changelog (tabla "Launchpad · Network · DEX ID"). | [inferido] Clasificar estos 20 como "launchpad" es por el nombre; la API no da un tipo de dex. |
| [medido] Con actividad hoy en megafilter (página 1 con pools de las últimas horas): `pump-fun`, `meteora-dbc`, `raydium-launchlab`, `letsbonk-fun`, `stonkfun`, `bags-fm`. Con actividad baja: `moonit` y `moonshot` (20 pools en 2–3 días; el último, de hoy). Sin actividad reciente: `metadao` (último pool el 2026-11-24), `printr-v2` (2026-04), `boop-fun` (2025-05), `daos-fun` (2025-03), `virtuals-solana` (2025-02). **Vacíos** (0 pools): `heaven`, `wavebreak`, `token-mill`, `zora`, `clanker-solana`, `easya-kickstart`, `memefun`. | `MF(dexes=<id>, page=1)` → `b/2026-12-02T18-49-22-678Z_0001` (pump-fun) … `b/2026-12-02T18-49-29-906Z_0021` (pumpswap); una sola ejecución, localizable con `ls data/raw/spike/b/2026-12-02T18-49-2*_<seq>_*`, seq 0001–0021 en el orden: pump-fun, meteora-dbc, raydium-launchlab, letsbonk-fun, boop-fun, moonit, moonshot, heaven, bags-fm, daos-fun, virtuals-solana, wavebreak, token-mill, zora, clanker-solana, printr-v2, easya-kickstart, stonkfun, memefun, metadao, pumpswap. | Por qué 7 IDs listados en `/dexes` salen vacíos en megafilter (¿no tienen pools indexados o megafilter los excluye?). Sin probar con otro endpoint. |
| [medido] `pumpswap` existe y es muy activo (≈128 pools/h en página 1); se trata **aparte**, como AMM de destino tras graduar, no como launchpad. También aparecen otros posibles destinos: `meteora-damm-v2`, `raydium`. | `MF(dexes=pumpswap, page=1)` → `b/2026-12-02T18-49-29-906Z_0021`. | [inferido] Qué fracción de los pools nuevos de pumpswap son graduaciones de pump-fun → pregunta e. |
| — | — | `letsbonk-fun` vs `raydium-launchlab`: la doc describe "Raydium Launchpad (LetsBonkFun)" como `raydium-launchlab`, pero hoy existe un ID `letsbonk-fun` aparte. Lo mismo con `bags-fm` vs `meteora-dbc`. ¿Se solapan pools entre IDs? Sin medir. |

## b. Megafilter: tamaño de página, profundidad, ritmo y estabilidad (193 llamadas de 400)

### Tamaño de página y comportamiento al final

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **20 pools por página** (coincide con la doc: "Returns up to 20 pools per page"). | Cualquier página llena, p. ej. `MF(pump-fun, page=1)` → `b/2026-12-02T18-49-22-678Z_0001`. | — |
| [medido] Pasado el final **no hay error**: devuelve 200 con `data: []` (11 bytes). La doc no documenta tope de páginas. | `MF(pump-fun, page=14524)` → `b/2026-12-02T18-50-48-691Z_0017`; `MF(pump-fun, page=100000)` → 200 vacío (ledger). | — |

### Tope exacto de páginas (sondas 1, 10, 100… y bisección)

| Launchpad | Última página válida (n) | Primera vacía | Evidencia (última válida · primera vacía) |
|---|---|---|---|
| pump-fun | **14523** (17) | 14524 | `b/2026-12-02T18-50-47-351Z_0016` · `b/2026-12-02T18-50-48-691Z_0017` |
| meteora-dbc | **648** (12) | 649 | `b/2026-12-02T18-50-51-495Z_0006` · `b/2026-12-02T18-50-52-229Z_0009` |
| raydium-launchlab | **211** (4) | 212 | `b/2026-12-02T18-50-56-011Z_0010` · `b/2026-12-02T18-50-53-762Z_0003` |
| stonkfun | **162** (10) | 163 | `b/2026-12-02T18-51-06-592Z_0010` · `b/2026-12-02T18-51-05-001Z_0007` |
| letsbonk-fun | **73** (3) | 74 | `b/2026-12-02T18-50-59-046Z_0007` · `b/2026-12-02T18-50-58-405Z_0005` |
| bags-fm | **47** (6) | 48 | `b/2026-12-02T18-51-01-785Z_0006` · `b/2026-12-02T18-51-01-985Z_0007` |
| moonshot | **9** (19) | 10 | `b/2026-12-02T18-51-11-942Z_0004` · `b/2026-12-02T18-50-09-472Z_0001` |
| moonit | **6** (10) | 7 | `b/2026-12-02T18-51-09-370Z_0003` · `b/2026-12-02T18-51-08-040Z_0002` |
| metadao | **2** (8) | 3 | `b/2026-12-02T18-51-13-789Z_0003` · `b/2026-12-02T18-51-13-496Z_0002` |
| boop-fun | **1** (4) | 2 | `b/2026-12-02T18-49-24-524Z_0005` · `b/2026-12-02T18-50-11-797Z_0001` |
| daos-fun, virtuals-solana, printr-v2 | 1 (1, 2, 2) [inferido: página 1 con <20 es la última; verificado solo en boop-fun] | — | página 1 (seq 0010, 0011, 0016 del primer lote) |

[medido] El tope crece mientras se lee (entran ~34 pools/min en pump-fun); la bisección de pump-fun duró ~17 s.

### Profundidad en días — el hallazgo principal

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **La "última página" no da la profundidad**: el orden por `pool_created_at` se rompe en la cola. La última página de pump-fun (14523) contiene pools del 24-26 nov desordenados; la de meteora-dbc (648) mezcla mayo 2025 y 26 nov 2026. | `b/2026-12-02T18-50-47-351Z_0016` (pump-fun 14523), `b/2026-12-02T18-50-51-495Z_0006` (meteora-dbc 648). | Por qué la cola trae pools recientes desordenados al final. |
| [medido] **La lista es densa (completa) solo ~7 días y luego pasa a una cola dispersa.** En pump-fun la caída es gradual, en unas 9 horas: la página 12812 (2026-11-25T21:21Z, ~6,9 d) cubre 33 s; la 13186 (2026-11-25T12:06Z, ~7,3 d) ya cubre 5,3 min (unas 10 veces menos densa). Más allá, las páginas saltan meses: la 14218 cubre 2026-08-13 entera. | `MF(pump-fun, page=13186)` → `b/2026-12-02T18-52-30-833Z_0010`; `page=12812` (2026-11-25T21:21, 33 s) → `b/2026-12-02T18-50-30-019Z_0005`; `page=14218` → `b/2026-12-02T18-50-31-442Z_0006`. | — |
| [medido] Con el filtro de edad, pump-fun tiene **41.429 pools creados entre 24 y 48 h atrás** (2.071 páginas × 20 + 9) y solo **1.919 pools creados entre 192 y 216 h atrás** (95 × 20 + 19). | `MF(pump-fun, pool_created_hour_min=24&pool_created_hour_max=48, page=2072)` (n=9) → `b/2026-12-02T18-54-51-832Z_0010`, `page=2073` vacía → `b/2026-12-02T18-54-50-604Z_0008`. `MF(pump-fun, pool_created_hour_min=192&pool_created_hour_max=216, page=96)` (n=19) → `b/2026-12-02T18-54-54-816Z_0007`, `page=97` vacía → `b/2026-12-02T18-54-54-208Z_0005`. | — |
| [inferido] A partir de ~7 días **megafilter deja de listar la mayoría de los pools** de pump-fun: de un día de 8-9 días de antigüedad queda ~4,6 % de lo que tiene un día de 1-2 días (comparando días distintos; el ritmo diario varía). Los que quedan **no son "los vivos"**: tienen volumen 24 h = 0 y reserva típica de ~$1.600 (ver g). | Mismos ficheros; reserva y volumen en `b/2026-12-02T18-50-47-351Z_0016`. | **Qué criterio decide qué pools se quedan** pasado el día ~7. Sin eso, la cola es una muestra con sesgo desconocido. |
| [medido] Punto en el que la densidad cae por debajo de 1/10 de la actual (bisección "la página cubre ≤10× lo que cubre la página 1"; es el final de una caída gradual, no un corte limpio): pump-fun **2026-11-25T12:06Z (~7,3 d)** · stonkfun 2026-11-25T11:53Z (~7,3 d) · bags-fm 2026-11-25T06:24Z (~7,5 d) · raydium-launchlab 2026-11-23T14:18Z (~9,2 d) · meteora-dbc ~2026-11-21/23 (9–11 d, zona de transición: la página 606 de 2026-11-21 cubre 46 min, densa, pero la 596 ya no). | pump-fun 13186/13187 (arriba); stonkfun 114/115 → `b/2026-12-02T18-52-40-202Z_0002` / `b/2026-12-02T18-52-41-359Z_0005`; bags-fm 40/41 → `b/2026-12-02T18-52-42-774Z_0002` / `b/2026-12-02T18-52-43-100Z_0003`; raydium-launchlab 177/178 → `b/2026-12-02T18-52-36-010Z_0002` / `b/2026-12-02T18-52-36-631Z_0004`; meteora-dbc 595/596/606/634 → `b/2026-12-02T18-52-33-482Z_0004`, `b/2026-12-02T18-52-34-519Z_0006`, `b/2026-12-02T18-50-50-785Z_0004`, `b/2026-12-02T18-50-51-179Z_0005`. | El corte de meteora-dbc es difuso: la bisección asume que las páginas densas y las dispersas no se mezclan, y aquí se mezclan. **letsbonk-fun** corta en 2026-12-01T14:54Z (~1,2 d): página 57 → `b/2026-12-02T18-52-38-371Z_0002`, página 58 (cubre 22 h) → `b/2026-12-02T18-52-38-697Z_0003`; ¿ID nuevo o poda distinta? Por qué raydium-launchlab y meteora-dbc aguantan ~9 d y pump-fun ~7 d. |
| [inferido] **Implicación go/no-go:** megafilter **no llega a 45–60 días** con cohortes completas; llega a ~7 días (pump-fun). Según CLAUDE.md, la ventana de 30 d no se puede reconstruir hacia atrás con megafilter. Las cohortes de hoy (completas desde el ~25-nov) permitirían seguir pools ~19 días hasta el 14-dic **si** los datos de pools muertos siguen accesibles por dirección (pregunta c, sin hacer). La cola dispersa **no debe usarse** como muestra: tiene sesgo de supervivencia. | Filas anteriores. | Decisión de ventana (7 d / 14 d): la toma Alejandro tras la pregunta c. |

### Filtros por antigüedad

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] La doc trae `pool_created_hour_min` / `pool_created_hour_max` ("Minimum/Maximum pool age in hours", tipo number). **Funcionan**: `max=1` devuelve pools de hace <1 h; `min=24&max=48` devuelve 2026-12-01T18:54 … 2026-11-30T18:54; `min=240` empieza en 2026-11-22T18:53 (justo 10 d). | `MF(pump-fun, pool_created_hour_max=1, page=1)` → `b/2026-12-02T18-54-21-801Z_0001`; `MF(pump-fun, pool_created_hour_min=24&pool_created_hour_max=48, page=1)` → `b/2026-12-02T18-54-23-343Z_0001`; `MF(pump-fun, pool_created_hour_min=240, page=1)` → `b/2026-12-02T18-54-28-955Z_0001`. Doc: docs.coingecko.com/reference/pools-megafilter. | ¿Aceptan fracciones de hora (p. ej. 0.25)? Sin probar. Útil para paginar por ventanas cortas y evitar el problema de empates (g). |
| [inferido] Los filtros de edad **no recuperan** lo podado: dentro de 192–216 h solo hay 1.919 pools. Se aplican sobre el mismo conjunto. | `b/2026-12-02T18-54-54-816Z_0007`. | — |

### Ritmo de pools nuevos

| Launchpad | Ritmo | Evidencia |
|---|---|---|
| pump-fun | [medido] **~2.020/h** (385 pools únicos en 11,4 min, 2026-12-02T18:41:18–18:52:43) · **41.429 en las 24 h** de 24–48 h atrás (~1.726/h) · 2 lecturas de la página 1 separadas 3,9 min: >20 nuevos (página llena, cota inferior). | 20 páginas seguidas `b/2026-12-02T18-53-15-430Z_0001` … `_0020`; filtro 24–48 h arriba; página 1 `b/2026-12-02T18-49-22-678Z_0001` y `b/2026-12-02T18-53-12-723Z_0001`. |
| meteora-dbc | [medido] 88–93/h (página 1: 20 pools en 12–13 min); 6 nuevos en 3,8 min | `b/2026-12-02T18-49-23-488Z_0002`, `b/2026-12-02T18-53-13-062Z_0002` |
| stonkfun | [medido] 36–38/h; 1 nuevo en 3,8 min | `b/2026-12-02T18-49-27-925Z_0018`, `b/2026-12-02T18-53-14-025Z_0005` |
| raydium-launchlab | [medido] 22–23/h; 1 nuevo en 3,8 min | `b/2026-12-02T18-49-23-881Z_0003`, `b/2026-12-02T18-53-13-323Z_0003` |
| letsbonk-fun | [medido] ~19/h (20 en 61 min); 0 nuevos en 3,8 min | `b/2026-12-02T18-49-24-196Z_0004`, `b/2026-12-02T18-53-13-605Z_0004` |
| bags-fm | [medido] ~2/h (20 en 11 h); 0 nuevos | `b/2026-12-02T18-49-25-777Z_0009`, `b/2026-12-02T18-53-14-356Z_0006` |
| moonit, moonshot, metadao, boop-fun, daos-fun, virtuals-solana, printr-v2 | [medido] <1/h (página 1 cubre días o meses) | página 1 del primer lote (seq 0005–0007, 0010, 0011, 0016, 0020) |
| pumpswap (aparte) | [medido] ~128/h | `b/2026-12-02T18-49-29-906Z_0021` |

[inferido] El ritmo de la página 1 con 20 pools es ruidoso (pump-fun dio 1.487/h y 2.631/h en dos lecturas); las cifras de ventanas largas son las fiables.

### Estabilidad de la paginación (pump-fun, 20 páginas seguidas)

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] 20 páginas leídas en 16 s (18:53:15–18:53:31): 400 pools, **385 únicos, 15 duplicados** (3,75 %), siempre entre páginas consecutivas. Ninguna página trae fechas fuera de orden. | `MF(pump-fun, page=1..20)` → `b/2026-12-02T18-53-15-430Z_0001` … `_0020`; análisis `scripts/spike/b-analyze.ts`. | — |
| [medido] Huecos: los 40 pools de dos lecturas anteriores de la página 1 que caían en el intervalo cubierto aparecen todos (0 huecos en este control). | `b/2026-12-02T18-49-22-678Z_0001`, `b/2026-12-02T18-53-12-723Z_0001`. | Control pequeño: **en g sí aparecen huecos** (2 de 329) por empates en el límite de página. |
| [inferido] Los duplicados se deben a pools nuevos que empujan la lista mientras se pagina (~34/min, caché de 30 s según la doc). | — | — |

## g. Marco muestral: ¿megafilter oculta pools por defecto? (73 llamadas de 300)

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido, doc] **Ningún parámetro de megafilter filtra por defecto.** `checks` no tiene valor por defecto; `include_unknown_honeypot_tokens` vale `false` por defecto pero "only takes effect when `checks=no_honeypot` is also specified"; `no_honeypot` "Not supported for Solana". No hay mínimos de liquidez o volumen por defecto. El `sort` por defecto es `h6_trending` (aquí siempre se fuerza `pool_created_at_desc`). | docs.coingecko.com/reference/pools-megafilter (Notes y parámetros); changelog "Megafilter: Include Unknown Honeypot Tokens". | — |
| [medido] Ventana fija **2026-12-02T18:42:37.9Z–18:52:37.9Z** (10 min), pump-fun, leída a las 18:55–18:56: megafilter por defecto **327** pools · `new_pools` filtrado por dex = pump-fun **329** · megafilter `checks=no_honeypot&include_unknown_honeypot_tokens=true` **328** · megafilter `checks=no_honeypot` **0**. | Resumen `g/frame-2026-12-02T18-55-37-896Z.json`. Por defecto: `MF(pump-fun, page=1..22)` → `g/2026-12-02T18-55-38-803Z_0001` … `_0022`. `/onchain/networks/solana/new_pools?page=1..27` → `g/…_0023` … `g/2026-12-02T18-56-08-211Z_0049`. `MF(pump-fun, checks=no_honeypot&include_unknown_honeypot_tokens=true, page=1..23)` → `g/2026-12-02T18-56-09-047Z_0050` … `_0072`. `MF(pump-fun, checks=no_honeypot, page=1)` → `g/2026-12-02T18-56-26-927Z_0073` (`data: []`). | Una sola ventana, un solo launchpad y una hora del día. |
| [medido] `checks=no_honeypot` en Solana **no se ignora: excluye todos los pools** (página 1 vacía). Con `include_unknown_honeypot_tokens=true` se recupera el conjunto completo. | `g/2026-12-02T18-56-26-927Z_0073`; `g/…_0050`–`_0072`. | [inferido] Todos los tokens de Solana tienen estado de honeypot "unknown". Pregunta d/f si interesa. |
| [medido] **Las diferencias no son filtros.** Los 2 pools que están en `new_pools` y no en megafilter por defecto (`solana_G76eo9qfXi3LNmvrPAdjTAEednUQ1CvBedKcMYezuNA9` "hh / USDC", creado 18:52:23Z; `solana_APtWC4foWFQmGrJVvmCPivaFb8Bpi12V84vjvYmhjYk6` "MERGE / NEURALINK", 18:44:10Z) **sí aparecen en otras lecturas de megafilter por defecto**. Ambos tienen un `pool_created_at` igual al límite entre dos páginas de esa pasada (18:52:23 = fin de la página 5 / inicio de la 6; 18:44:10 = página 19 / 20). Igual con `solana_5kVbawoLyuY1fazur8GQoWTM9gpfXiGEQuNiBAy25qQr` "PUMP / SOL" (18:47:16Z), que falta en la variante `include_unknown` pero está en la de por defecto. | G76…: `b/2026-12-02T18-53-15-430Z_0001` (MF por defecto, página 1), `g/2026-12-02T18-55-59-171Z_0029` (new_pools p7), `g/2026-12-02T18-56-12-782Z_0055`. APtWC…: `b/2026-12-02T18-53-28-066Z_0015` (MF por defecto, página 15), `g/2026-12-02T18-56-06-819Z_0046`, `g/2026-12-02T18-56-24-473Z_0069`. Límites: `g/2026-12-02T18-55-41-868Z_0005`, `g/2026-12-02T18-55-42-587Z_0006`, `g/2026-12-02T18-55-53-712Z_0019`, `g/2026-12-02T18-55-54-613Z_0020`. 5kVb…: `g/2026-12-02T18-55-49-832Z_0014`, `g/2026-12-02T18-56-04-108Z_0040`. | [inferido] Causa: orden inestable entre pools con el mismo `pool_created_at` al cortar páginas. **Consecuencia para la ingesta**: una pasada pierde ~0,3–0,6 % de los pools; hay que hacer pasadas solapadas, deduplicar, o paginar por ventanas de edad. |
| [medido] Unión de todas las lecturas: los 329 pools de `new_pools` en la ventana están en megafilter, y megafilter no tiene ninguno en la ventana que falte en `new_pools`. **En esta ventana, megafilter por defecto no oculta pools de pump-fun.** | Ficheros de la fila anterior; `g/frame-…json` (`only_in_default: 0`). | Fuera de los primeros ~7 días sí desaparecen pools (ver b). `new_pools` solo cubre 48 h (doc), así que no sirve de control más atrás. |
| [medido] `new_pools` mezcla todos los dex: en sus 27 páginas hubo 440 pump-fun, 30 pumpswap, 29 meteora-damm-v2, 20 meteora-dbc, 7 raydium-launchlab, 4 stonkfun, 2 letsbonk-fun y otros. | `g/frame-…json` (`new_pools.dexes_seen`). | — |
| [medido] **Distribución de `reserve_in_usd`** en megafilter (pump-fun): pools creados en la ventana (n=327): ninguno null ni 0, mín. $1,23, p10 $40, p25 $440, **mediana $1.610**, p75 $1.912, p90 $2.817, máx. $57.546; 12 < $10 y 45 < $100. Cola dispersa (>7 d, n=290): **9 con reserva 0**, p. ej. `solana_DDV19NThCeiD2SCr5oNiBCqKBWjLZwTtPyq7a3pL9vWz` (creado 2025-08-20); mediana $1.610. Creados hace 192–216 h (n=159): 4 con reserva 0, p. ej. `solana_6jSCyeymCZAi7Epi5QuGdNrSq9pJ52r6MKW3tjr2rsss`; mediana $1.631. | `scripts/spike/g-reserve.ts` sobre `g/…_0001`–`_0022`, las páginas de b > 13186 sin filtro y las páginas de b con `pool_created_hour_min=192`. | — |
| [inferido] **`reserve_in_usd` no indica que el pool esté vivo** en pump-fun: pools con volumen 24 h = 0 durante días conservan ~$1.600, que coincide con la mediana de los pools recién creados (probablemente la reserva inicial de la curva de bonding). Esto cuadra con la lección de rug-radar: la liquidez de la curva no es liquidez negociable. | `b/2026-12-02T18-50-47-351Z_0016` (vol24 = 0, reservas $1.5k–2.4k). | Confirmar con OHLCV/trades (pregunta c) antes de usarlo en la definición de "vivo". |

## c. ¿Responden por dirección los pools que megafilter ya no lista? (125 llamadas de 150)

Abreviaturas: `P(x)` = `/onchain/networks/solana/pools/x`; `OH(x, tf, q)` = `/onchain/networks/solana/pools/x/ohlcv/tf?q`;
`TP(m)` = `/onchain/networks/solana/tokens/m/pools`; `TI(m)` = `/onchain/networks/solana/tokens/m/info`.
Ficheros raw en `c/`. Resumen por token en `c/setA-2026-12-02T19-26-45-476Z.json`.

### Conjunto A: 17 tokens del 2026-09-26 (~67 días)

**Origen (aclarado el 13-dic):** los mints y pools salen sin red de `data/raw/demo-20260926.jsonl.gz`, que es la **grabación demo
pública de solana-rug-radar**, el proyecto anterior del autor (repo público con licencia MIT: github.com/alebeta06/solana-rug-radar,
`samples/demo-20260926.jsonl.gz`; 34.744 tramas de 17 tokens). Se usaron sus eventos `token_create` y `graduation` como un conjunto
de pools que se sabe muertos, para comprobar si un pool muerto sigue respondiendo. La grabación no está en este repo (`data/raw/` está
en `.gitignore`). Ningún script de este repo la lee: la lista se extrajo con un comando suelto y está en `data/raw/spike/c/setA.txt`.
Ningún token suyo está en los lotes 1, 2 ni test, así que no entra en ninguna cifra publicada (km, naive, signals, chain). Sí entra en
la muestra forzada de la prueba H-TM (FINDINGS F3). **[medido] Los 17 son lanzamientos de
Meteora DBC, no de pump-fun, y los 17 graduaron a `meteora_damm2`** según la grabación. Por decisión
de Alejandro se usa la curva DBC en lugar de la de pump-fun, y además el pool de destino.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Los 17 tokens responden** en `TP(mint)`, con 2–3 pools cada uno, todos creados el 2026-09-26: `meteora-dbc` (curva), `meteora-damm-v2` (destino) y, en 12 de ellos, también `pumpswap`. Todos tienen volumen 24 h = 0; la reserva de la curva es $0 y la del destino va de $0 a $17. | `TP(9F8fWC1DaUprEDiQckD8UHncBQKG1azudu9dxTWCnPbM)` → `c/2026-12-02T19-22-21-394Z_0001` … `TP(4SxaNZYLKrwAGkFoobfFVrub8wRfQapciKLSccrXoKFi)` → `c/2026-12-02T19-25-28-435Z_0065` (uno cada 4 seq: 0001, 0005, …, 0065). | [inferido] Los pools de `pumpswap` de tokens graduados en DBC parecen creados por terceros; relevante para detectar la graduación (pregunta e). |
| [medido] **En 2 tokens la curva DBC no aparece en `TP`**: `B2ZRWKYcSXhjowAXvm8QHatSTTSejd8UDr7W3XVH6svd` y `7sGBPoiQyxybw6TC7PuRgco4fi36nk4zvZB9ny1Cfour` solo listan damm-v2 y pumpswap. Su pool de curva sí responde por dirección (ver abajo). | `c/2026-12-02T19-24-56-787Z_0053`, `c/2026-12-02T19-25-17-976Z_0061`. | [inferido] `TP` omite pools sin ninguna operación indexada (en ambos, `completed_at` = `pool_created_at`). No se probó `include_inactive_source=true` porque ningún `TP` salió vacío. |
| [medido] **El endpoint del pool de la curva responde 200 en los 17** (ningún 404). En la curva muerta: `reserve_in_usd: "0.0"`, `volume_usd` = `"0.0"` en todos los plazos, transacciones 24 h = 0, `market_cap_usd: null`, `locked_liquidity_percentage: null`, y `launchpad_details` = `{graduation_percentage: 100, completed: true, completed_at, migrated_destination_pool_address}`. La dirección de destino coincide con la de la grabación. | `P(5u9dNvJu2T4PGX2JutgE2xLHejUywgGgnBrFSdPwyqE9)` → `c/2026-12-02T19-22-21-633Z_0002` (y uno por token: seq 0002, 0006, …, 0066). | — |
| [medido] En las 2 curvas sin operaciones, **los campos de actividad vienen `null`, no 0**: `volume_usd.{m5…h24}: null` y `transactions.h24.{buys,sells,…}: null`. | `P(32aTfRpQ81UzkmW1faWtPerJUdcXugkdGcUve6XTt4xG)` → `c/2026-12-02T19-24-57-016Z_0054`; `P(GwzjpG5dxEXP1jZXYQGf6aTAjmZH6SfpnfCNBhbTDut6)` → `c/2026-12-02T19-25-18-231Z_0062`. | El parser tendrá que tratar igual `null` y `"0.0"`. |
| [medido] **Los 17 pools de destino responden en una sola llamada** a `pools/multi` (17 de 17). Todos son `meteora-damm-v2`, con `launchpad_details: null`, volumen 24 h = 0 y reserva entre $0,0000009 y $16,59. | `/onchain/networks/solana/pools/multi/3XhYj5…,7MozN7…,…` (17 direcciones) → `c/2026-12-02T19-25-35-234Z_0069`. | — |
| [medido] **OHLCV de la curva, `limit=1000`:** 15 curvas devuelven exactamente **1 vela day (2026-09-26) y 1 vela hour**. Las 2 curvas sin operaciones devuelven `ohlcv_list: []` (lista vacía, 200, no 404). | `OH(5u9dNvJu…, day, limit=1000)` → `c/2026-12-02T19-22-26-781Z_0003` (vela: volumen $15.288,75); `OH(32aTfRpQ…, day, limit=1000)` → `c/2026-12-02T19-25-05-832Z_0055` (vacía). Resto: seq 0003/0004, 0007/0008, …, 0067/0068. | Discrepancia con la grabación: en 9F8f… la grabación tiene swaps en DBC hasta las 14:50, pero GeckoTerminal da la curva por completada a las 13:41:50 y solo tiene la vela de las 13:00. No investigado (la grabación es de otro proyecto). |
| [medido] **OHLCV del destino (5 tokens), `limit=1000`:** con `day`, 4 pools tienen 5–6 velas del 2026-09-26 al 2026-11-04, y las posteriores al primer día tienen volúmenes de **$0,002–0,008** (operaciones "polvo"). El quinto (7bNue…) tiene 1 vela, del 2026-09-26. | `OH(3GyzhWCPYooCys5QuVtVCsLBPNp7BQ4mQygT9ffCd3QU, day, limit=1000)` → `c/2026-12-02T19-25-40-200Z_0070`; demás: seq 0073, 0076, 0079, 0082. | [inferido] Un umbral de volumen bajo ($1) clasifica como muerto a un pool que solo tiene polvo; sin umbral, seguiría "vivo" el 2026-11-04. Hay que fijarlo en la definición de "vivo". |
| [medido] **Con `hour` y sin `before_timestamp`, solo se ven las velas recientes:** en 4 destinos con operaciones hasta el 2026-11-04 devuelve **1 sola vela (2026-11-04T10:00Z)**. Con `before_timestamp=1793786399` (1 s antes de esa vela) aparecen otras **6 velas, del 2026-09-26T13:00Z al 2026-10-04T15:00Z**. En cambio, en pools cuya última vela es del 2026-09-26 (7bNue… destino y las 15 curvas), `hour` sin `before_timestamp` sí devuelve las velas del 26-09. | `OH(3GyzhWC…, hour, limit=1000)` → `c/2026-12-02T19-25-42-013Z_0071` (1 vela); `OH(3GyzhWC…, hour, limit=1000&before_timestamp=1793786399)` → `c/2026-12-02T19-27-46-794Z_0001` (6 velas); 7bNue… destino → `c/2026-12-02T19-25-45-540Z_0074`. | [inferido] `hour` mira solo una ventana de ~`limit` horas hacia atrás desde `before_timestamp` (por defecto, ahora). Si esa ventana está vacía, devuelve las últimas velas que haya. **Para cubrir desde el lanzamiento hasta hoy hay que paginar con `before_timestamp`**: a 1.000 h por llamada, unas 2 llamadas por pool para 67 días. |
| [medido] **Con `day` y `limit=1000` basta una llamada**: llega hasta el lanzamiento, y la doc permite hasta 6 meses por llamada. Pedir antes del lanzamiento devuelve vacío: `before_timestamp` = primera vela − 1 da `ohlcv_list: []`. **Sin `limit`** (por defecto 100), `day` devuelve lo mismo en este pool (1 vela). | `OH(5u9dNvJu…, day)` → `c/2026-12-02T19-26-30-098Z_0085`; `OH(5u9dNvJu…, hour, limit=1000&include_empty_intervals=true&before_timestamp=1790427599)` → `c/2026-12-02T19-26-41-039Z_0087` (vacía); `OH(5u9dNvJu…, hour, limit=1000&before_timestamp=1790450898)` → `c/2026-12-02T19-26-45-475Z_0088` (1 vela). | — |
| [medido] **`include_empty_intervals=true` solo rellena entre la primera y la última operación**: en el destino 3GyzhWC…, `day` pasa de 5 a **40 velas (2026-09-26 → 2026-11-04), 35 con volumen 0**, pero no llega hasta hoy. En la curva 5u9dNvJu…, `hour` sigue teniendo 1 sola vela. Los días sin operaciones, sin este parámetro, **no aparecen** (la doc: "Intervals with no swaps are skipped by default"). | `OH(3GyzhWC…, day, limit=1000&include_empty_intervals=true)` → `c/2026-12-02T19-27-48-994Z_0002`; `OH(5u9dNvJu…, hour, limit=1000&include_empty_intervals=true)` → `c/2026-12-02T19-26-35-214Z_0086`. | [inferido] El día de muerte no se puede leer como "la última vela": un pool con polvo esporádico tiene velas sueltas semanas después. |
| [medido] **Token info (5 tokens) responde 200 en los 5**: `mint_authority: "no"`, `freeze_authority: "no"` (cadenas de texto, no booleanos), `is_honeypot: "unknown"`, `gt_score` entre 33,8 y 40,3, `launchpad_details.completed: true`, concentración top-10 entre 78 % y 95 % (`holders.last_updated` 2026-10-28 en 9F8f…). `holders.count` es `null` en 4 de 5 (5 en CgqM4N…). | `TI(9F8fWC…)` → `c/2026-12-02T19-25-42-444Z_0072`; `TI(7bNueU…)` → `c/2026-12-02T19-25-45-851Z_0075`; `TI(Gf9hX5…)` → `c/2026-12-02T19-25-57-767Z_0078`; `TI(CgqM4N…)` → `c/2026-12-02T19-26-11-395Z_0081`; `TI(FMbbdN…)` → `c/2026-12-02T19-26-24-541Z_0084`. | Mint/freeze authority contra RPC (pregunta f). La fecha de los holders es de octubre, así que no es la del lanzamiento. |
| [medido, sin gastar llamadas] **Ninguno de los 34 pools ni de los 17 mints** del conjunto A aparece en los 239 ficheros raw de megafilter de b y g. | `grep` sobre `b/*megafilter*` y `g/*megafilter*`. | **No concluyente**: de meteora-dbc solo se leyeron ~20 de 648 páginas, y `meteora-damm-v2` no se consultó en megafilter. |

### Conjunto B: 10 pools de pump-fun en el borde de la zona densa (~7 días)

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] Ventana `pool_created_hour_min=162&pool_created_hour_max=168` (de 6,75 a 7 días; leída a las 19:28Z): **549 páginas** (548 × 20 + 17 = 10.977 pools en 6 h), así que a esa edad la lista sigue siendo densa. Página elegida al azar: **28**. 10 pools elegidos al azar sin reemplazo (`node:crypto randomInt`), creados entre 2026-11-26T01:03:29Z y 01:04:13Z. | `MF(pump-fun, pool_created_hour_min=162&pool_created_hour_max=168, page=549)` (n=17) → `c/2026-12-02T19-28-19-580Z_0014`, y `page=550` (vacía) → `c/2026-12-02T19-28-15-570Z_0005` (el slug del nombre recorta el número de página; la petición exacta está en el ledger); página 28 → `c/2026-12-02T19-28-19-967Z_0015`. Lista completa en **`data/raw/spike/c/boundary-pools.json`**, para volver a consultarla cuando decida Alejandro. | — |
| [medido] **Hoy los 10 responden 200** en `P(addr)`. Los 10: sin graduar (`completed: false`), transacciones 24 h = 0 y volumen 24 h = 0; reserva de $7,80 a $4.416. OHLCV `hour` (`limit=1000`): **0 velas en 1 pool**, 1 vela en 6, 2 velas en 2 y 5 velas en 1 (la última, 2026-11-27T19:00Z). | `P(7Fy8K2gbXbMHRoBaUZ3nFT7AbteVDvf5PyqeZncCExdc)` → `c/2026-12-02T19-28-20-192Z_0016`, `OH(7Fy8K2gb…, hour, limit=1000)` → `c/2026-12-02T19-28-20-423Z_0017` (5 velas); `H2Lh93nGffaU2MBno1eVqNt7cPjCWGRQvZcjfksA6aT` → `c/2026-12-02T19-28-21-297Z_0020` / `c/2026-12-02T19-28-23-725Z_0021` (reserva $613,27, **0 velas**); demás en `c/2026-12-02T19-28-2*` y `c/2026-12-02T19-28-3*` (seq 0016–0035, pool y OHLCV alternos). | [inferido] Un pool con reserva > 0 y sin ninguna vela puede ser una curva con solo la compra inicial del creador. Sin comprobar on-chain. |
| [medido] **Anomalía:** `4bpnAK42fv9pa8QmsRRcfWvjCfzo1CAMw9Ts8wjYt6we` tiene `launchpad_details.graduation_percentage: -36.66`, un valor negativo, con reserva $7,80. | `P(4bpnAK42…)` → `c/2026-12-02T19-28-28-344Z_0030`. | Por qué es negativo; no usar `graduation_percentage` sin validarlo. |

#### Recheck del conjunto B: 2026-12-03, a los ~7,7 días (23 llamadas de c)

Script: `scripts/spike/c-recheck.ts`, fase `mf` (¿sigue megafilter listando los pools?) y fase `pools` (`P` + `OH`).
Resumen: `c/recheck-mf-2026-12-03T17-37-47-872Z.json`, `c/recheck-mf-2026-12-03T17-38-05-787Z.json` y
`c/recheck-pools-2026-12-03T17-52-07-045Z.json` (incluye los valores de ayer para comparar).

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **El filtro de edad acepta fracciones de hora, pero devuelve un rango desplazado 1–2 min hacia atrás respecto a lo pedido.** Al pedir la ventana 01:03:00–01:05:00Z, la respuesta trae 5 pools de **01:02:20 a 01:03:26Z**. Al pedir 00:58–01:10Z, trae 29 pools de **00:57:11 a 01:08:12Z**. Por eso la primera llamada no servía como prueba: no cubría el minuto de los pools (01:03:29–01:04:13Z). | `MF(pump-fun, pool_created_hour_min=184.5466&pool_created_hour_max=184.58, page=1)` → `c/2026-12-03T17-37-48-*_0001`; `MF(pump-fun, pool_created_hour_min=184.4682&pool_created_hour_max=184.6683, page=1)` → `c/2026-12-03T17-38-06-178Z_0001` y `page=2` (n=9, fin) → `c/2026-12-03T17-38-06-459Z_0002`. | [inferido] El servidor parece calcular la edad respecto a un "ahora" con 1–2 min de retraso (¿caché?). Al filtrar por edad, añadir margen. |
| [medido] **Poda parcial a los ~7,7 días:** en la ventana 00:57–01:08Z megafilter lista **29 pools** (todos con volumen 24 h = 0). **9 de los 10 pools del conjunto B ya no aparecen**. **`7Fy8K2gbXbMHRoBaUZ3nFT7AbteVDvf5PyqeZncCExdc` sigue listado.** | Mismos ficheros (`c/2026-12-03T17-38-06-178Z_0001`, `…_0002`). | [inferido] Con la densidad de ayer (~33 pools/min en la zona completa) esa ventana tendría unos 400 pools, así que la mayor parte ya está podada. |
| [medido] **Los 9 podados responden 200** en `P(addr)` y en `OH(addr, hour, limit=1000)`. Reserva, volumen 24 h (0), transacciones 24 h (0) y `launchpad_details` son **idénticos a los de ayer** (incluido `graduation_percentage: -36.66` en 4bpnAK42…). Las velas no cambian en 8 de los 9: ninguna vela nueva y la misma última vela. | `P(7GQUYhaK…)` → `c/2026-12-03T17-52-08-068Z_0003`, `OH(7GQUYhaK…, hour, limit=1000)` → `c/2026-12-03T17-52-08-331Z_0004`; demás: seq 0005–0020, pool y OHLCV alternos, en el orden de `boundary-pools.json`. | — |
| [medido] **Excepción: `H2Lh93nGffaU2MBno1eVqNt7cPjCWGRQvZcjfksA6aT` (podado) pasa de 0 velas a 1**: ayer `OH(…, hour)` devolvía `ohlcv_list: []`, y hoy trae una vela de **2026-11-26T01:00Z** (la hora de su creación) con volumen $141,47. Su reserva ($613,27) y sus transacciones 24 h (0) no cambian. | Ayer: `c/2026-12-02T19-28-23-725Z_0021`; hoy: `OH(H2Lh93nG…, hour, limit=1000)` → `c/2026-12-03T17-52-08-807Z_0006`. | [inferido] GeckoTerminal indexó tarde una operación de la primera hora: **el OHLCV de un pool puede cambiar hacia atrás días después**. Las velas leídas en tiempo real no son definitivas. |
| [medido] **Control todavía listado (`7Fy8K2gb…`):** responde 200 y todo es idéntico a ayer: reserva $2.158,89, volumen 24 h 0, 5 velas, la última de 2026-11-27T19:00Z. Es el **único de los 10 con actividad después del primer día de vida**: ayer tenía 5 velas y los demás 0–2 velas, todas del 2026-11-26. | `P(7Fy8K2gb…)` → `c/2026-12-03T17-52-07-495Z_0001`, `OH(7Fy8K2gb…, hour, limit=1000)` → `c/2026-12-03T17-52-07-756Z_0002`. | [inferido] **La poda podría depender de la última actividad, no solo de la edad.** Con n = 1 no está demostrado. |
| [medido] **El acceso a pools podados queda confirmado también en pump-fun**: 9 de 9 responden 200 en `P` y `OH` a los ~7,7 días, ya fuera de megafilter. | Ledger: 20 llamadas de c del 2026-12-03T17:52Z, todas con 200. | **Comprobar si la poda por inactividad empieza antes de los 7 días.** Si fuera así, las cohortes más antiguas del snapshot (`cohorts-2026-12-02.jsonl`) ya habrían perdido pools inactivos al capturarse, y la supervivencia estaría sesgada al alza. |

### Qué devuelven los pools claramente muertos (resumen)

| Respuesta | Evidencia |
|---|---|
| [medido] **Nunca 404** en 17 curvas, 17 destinos (multi), 17 `TP`, 5 `TI` y 10 pools del borde: todo 200. Un pool muerto **sigue siendo consultable por dirección** a los ~67 días (Meteora DBC/damm-v2) y, ya podado de megafilter, a los ~7,7 días (pump-fun, 9 de 9). | Ledger: 148 llamadas con `question: "c"`, todas con status 200. |
| [medido] Lo que sí cambia: `reserve_in_usd` `"0.0"` o casi 0 ($0,0000009); `volume_usd` `"0.0"` o `null` (si nunca hubo operaciones); `transactions.h24` en 0 o `null`; `market_cap_usd: null`; `ohlcv_list: []` si nunca hubo operaciones; las velas se cortan en la última operación (aunque sea polvo de $0,003). | Ejemplos citados en las tablas anteriores: `c/2026-12-02T19-22-21-633Z_0002`, `c/2026-12-02T19-24-57-016Z_0054`, `c/2026-12-02T19-25-05-832Z_0055`, `c/2026-12-02T19-25-40-200Z_0070`. |
| [inferido] **Consecuencia para el estudio:** megafilter sirve para **enumerar** cohortes (pools de ≤ 7 días) y el endpoint de pool + OHLCV `day` sirve para **seguirlas** después de la poda. Medido en Meteora DBC/damm-v2 a 67 días y en pump-fun a ~7,7 días, ya podados (recheck del conjunto B). Dos cautelas: el OHLCV puede cambiar hacia atrás (H2Lh93nG…), y la poda podría depender de la inactividad (sin demostrar). | — |

## snapshot. Captura de direcciones de cohortes antes de la poda (1.525 llamadas de 1.600)

Es una captura de datos, no una ingesta: solo se leen páginas de la lista `MF(...)` (sin filtro de edad), sin
consultar pools ni OHLCV. Se capturó el 2026-12-02 entre 19:39 y 19:59 UTC con `scripts/spike/snap-cohorts.ts`,
en 4 procesos seguidos (nunca a la vez). Los ficheros raw están en `snap/`.

**Salida** (en `data/raw/snapshots/`, fuera del repo porque `data/raw/` está en `.gitignore`; 15 MB):
- `cohorts-2026-12-02.jsonl`: una línea por pool con `pool_id`, `pool_address`, `base_token_mint`, `dex`,
  `pool_created_at`, `reserve_in_usd_at_capture`, `launchpad_details`, `page`, `raw_file` y `captured_at`.
- `cohorts-2026-12-02.summary.json`: resumen por launchpad (método, páginas, páginas descartadas, duplicados, rango
  de fechas y pools/hora).
- `edges-2026-12-02T19-40-04-379Z.json`: última página densa de cada launchpad.
- `pumpfun-sample-pages-2026-12-02.json`: las 500 páginas sorteadas, guardadas **antes** de pedirlas.

### Método

| Paso | Detalle | Evidencia |
|---|---|---|
| 1. Bordes | Para cada launchpad, bisección de la última página densa. Se usa el mismo criterio que en b: una página es densa si cubre como mucho `maxSpanMin` (pump-fun 8 min, meteora-dbc 130, raydium-launchlab 510, letsbonk-fun 610, stonkfun 300, bags-fm 4.320; unas 10 veces lo que cubría la página 1 en b). Antes de bisecar se comprueba que el límite inferior es denso y el superior disperso. [medido] Últimas páginas densas: pump-fun **13339**, meteora-dbc **588**, raydium-launchlab **174**, letsbonk-fun **57**, stonkfun **116**, bags-fm **41**. 49 llamadas. | `edges-…json`; páginas límite: pump-fun 13339 → `snap/2026-12-02T19-39-39-906Z_0005`, meteora-dbc 588 → `snap/2026-12-02T19-39-54-512Z_0021`, raydium-launchlab 174 → `snap/2026-12-02T19-39-56-279Z_0026`, letsbonk-fun 57 → `snap/2026-12-02T19-39-58-812Z_0034`, stonkfun 116 → `snap/2026-12-02T19-40-02-082Z_0043`, bags-fm 41 → `snap/2026-12-02T19-40-04-378Z_0049`. |
| 2. pump-fun | **Muestra de 500 páginas sorteadas al azar y sin reemplazo** entre 1 y 13339 (Fisher-Yates parcial con `node:crypto randomInt`). Se piden en el orden del sorteo. Se descarta cualquier página que no sea densa y se deduplica por `pool_id`. 500 llamadas. | `pumpfun-sample-pages-…json`; `summary.json` → `per_launchpad.pump-fun`. |
| 3. Resto | **Enumeración completa** de las páginas 1..última densa de meteora-dbc, raydium-launchlab, letsbonk-fun, stonkfun y bags-fm, en orden y deduplicando por `pool_id`. Ninguno supera 700 páginas. 588 + 388 llamadas. | `summary.json` → `per_launchpad.<dex>`. |

**Por qué la muestra de pump-fun es uniforme** [inferido]: en la zona densa la lista contiene todos los pools,
ordenados por `pool_created_at` y en páginas de 20. Sortear páginas de forma uniforme da a cada pool la misma
probabilidad de entrar (~500/13339 ≈ 3,7 %). Por tanto, la muestra es uniforme **por pool**, no por hora de reloj:
cada día y cada hora están representados en proporción a los pools que se crearon en ella. Para "uniforme en el
tiempo" en el sentido de una cohorte por día, se pondera por día. Pedir las páginas en orden aleatorio evita que el
desplazamiento de la lista durante la ejecución afecte más a una zona que a otra.
[medido] Pools de la muestra por día UTC: 25-11: 420 (día parcial: el borde) · 26: 1.517 · 27: 1.605 · 28: 1.000 ·
29: 1.179 · 30: 1.555 · 01-12: 1.384 · 02-12: 1.098 (día parcial).
[medido] meteora-dbc (enumeración completa, con el corte de 7 días) **no baja** el sábado 28-11: 26: 1.461 · 27: 1.377 · **28: 1.526** · 29: 1.695 · 30: 1.762. [inferido] Por eso la caída de pump-fun el 28-11 (1.000) **puede ser ruido del muestreo por páginas**, no un día con menos lanzamientos; no se puede confirmar sin la enumeración completa de pump-fun.

### Resultado

| Launchpad | Método | Páginas pedidas | Descartadas (no densas) | Duplicados descartados | n (únicos) | `pool_created_at` | Pools/hora |
|---|---|---|---|---|---|---|---|
| pump-fun | muestra 500 de 13339 | 500 | 4 (13223, 13239, 13284, 13301; 8,7–12,9 min) | 162 | **9.758** | 2026-11-25T07:02:50Z – 2026-12-02T19:32:47Z | ~1.478 [inferido: 13339 × 20 / rango] |
| meteora-dbc | completa 1..588 | 588 | 0 | 16 | **11.744** | 2026-11-25T19:08:12Z – 2026-12-02T19:52:01Z | 69,6 |
| raydium-launchlab | completa 1..174 | 174 | 1 (174; 832 min) | 0 | **3.460** | 2026-11-24T16:02:09Z – 2026-12-02T19:53:37Z | 17,7 |
| stonkfun | completa 1..116 | 116 | 9 (9, 58, 59, 60, 62, 89, 113, 114, 116; 317–790 min), **recuperadas después sin red** (+180 pools) | 0 | **2.320** | ver `summary.json` | ver `summary.json` |
| letsbonk-fun | completa 1..57 | 57 | 0 | 1 | **1.139** | 2026-12-01T15:00:25Z – 2026-12-02T19:47:19Z | 39,6 |
| bags-fm | completa 1..41 | 41 | 0 | 0 | **820** | 2026-11-22T06:46:14Z – 2026-12-02T19:41:02Z | 3,2 |
| **Total** | | **1.476** | 5 sin recuperar (14 − 9 de stonkfun) | 179 | **29.241** | | |

[medido] Comprobaciones sin red (`scripts/spike/snap-analyze.ts`, antes de la recuperación de stonkfun): 29.061 filas con
29.061 `pool_id` distintos, ningún campo obligatorio vacío y todos los `raw_file` existen. Después de la recuperación
(`scripts/spike/snap-fixup.ts`): 29.241 filas, todas con `pool_id` distinto. `launchpad_details` es `null` en todas: **megafilter no
devuelve ese campo** (comprobado en los raw de b), así que la graduación habrá que sacarla de otro endpoint (pregunta e).
`reserve_in_usd_at_capture` es `null` en 1 pool (`solana_2nNVNW4nAJ7pVLozWb1nYzvmygw8Yhua98DpyjoFaLnk`, meteora-dbc).

### Límites

| Límite | Detalle | Qué hacer |
|---|---|---|
| **El criterio de "densa" deja pasar páginas ya podadas** | [medido] En la traza de bordes, la página 13163 de pump-fun (2026-11-25T15:48Z) cubre 4,2 min y la 13339 (2026-11-24T14:19Z) cubre 7,5 min: unos 160 pools/h, frente a ~2.000 en la zona completa. Ambas pasan el umbral de 8 min. [medido] En la muestra, la mediana de lo que cubre una página es de 0,4–1,1 min en todos los tramos de 6 h desde el 2026-11-25T18h, pero sube a 3,97 min en el tramo del 25-11T12h y a 7,05 min en el del 25-11T06h. [inferido] **La zona completa acaba hacia los 7,0 días de antigüedad en el momento de la captura** (entre 2026-11-25T16:14 y 19:40Z en pump-fun). meteora-dbc empieza en 2026-11-25T19:08Z, también ~7,0 d. | Página 12812 → `snap/2026-12-02T19-39-29-892Z_0001` (0,8 min); 13163 → `snap/2026-12-02T19-39-38-519Z_0004`; 13339 → `snap/2026-12-02T19-39-39-906Z_0005`. **Para el análisis, recortar cada cohorte a los pools con menos de 7 días en `captured_at`.** [medido] Quedan fuera: pump-fun 160 (en 8 páginas), meteora-dbc 50, raydium-launchlab 168, stonkfun 62 (20 antes de recuperar sus 9 páginas), bags-fm 31, letsbonk-fun 0. Ver "Regla de análisis" más abajo. |
| Empates en el límite entre páginas | [medido en g] Pools con el mismo `pool_created_at` al cortar una página pueden saltarse (~0,3–0,6 % en una pasada). En la enumeración completa no se hizo una segunda pasada. | [inferido] Faltará ~0,5 % de los pools de cada launchpad, y no está claro que sea al azar. |
| Desplazamiento durante la ejecución | [medido] Mientras se pagina entran pools nuevos y la lista se desplaza: en pump-fun, ~34 pools/min durante 10,8 min, es decir, unas 18 páginas. Ese desplazamiento causa los 162 duplicados de pump-fun y los 16 de meteora-dbc (descartados por `pool_id`). [inferido] En orden descendente, el desplazamiento crea duplicados, no huecos. Pero la última página de cada enumeración acaba unos minutos más atrás de lo que marcaba el borde. | — |
| Borde de letsbonk-fun | [medido] Solo hay pools desde 2026-12-01T15:00Z (~1,2 d); la página 58 ya cubre 22 h. | Sin resolver: ¿el ID `letsbonk-fun` es reciente, o sus pools antiguos aparecen como `raydium-launchlab`? |
| Páginas descartadas en enumeraciones completas | [medido] stonkfun tenía 9 páginas "no densas" dentro de su zona densa (p. ej. la 9 y la 58–62), con 317–790 min por página. [inferido] A ~12 pools/h, una pausa de actividad hace que una página cubra más de 300 min aunque esté completa. | **Hecho**: se recuperaron sin red de los raw de `snap/` (`scripts/spike/snap-fixup.ts`). Son 180 pools, 0 duplicados, marcados con `recovered_from_discarded_page: true` y con `captured_at` = hora de guardado del raw. |
| Páginas de pump-fun descartadas en la muestra | [medido] De las 500 páginas sorteadas, 4 (13223, 13239, 13284 y 13301) se descartaron por poca densidad (cubren 8,7–12,9 min, por encima del umbral de 8): sus pools no están en el fichero (496 páginas, 9.920 pools vistos). | La fracción de muestreo real es 496/13.339 = 0,037184 y los pesos la usan (`scripts/pipeline/lib/population.ts`). [inferido] **Posible sesgo menor**: las 4 están en el extremo antiguo de la ventana; se anota en la metodología. |
| pump-fun es una muestra | 9.758 pools de ~266.780 (13339 × 20). | Suficiente para estimar supervivencia por cohorte diaria (~1.000–1.600 por día). |

### Regla de análisis: corte de edad (no se borra ninguna fila)

**Solo entran en el análisis los pools con menos de 7 días de antigüedad en `captured_at`** (`captured_at − pool_created_at < 7 d`).
Los de 7 días o más son supervivientes que megafilter no había podado. Incluirlos sesgaría la supervivencia al alza,
así que quedan excluidos por sesgo, aunque siguen en el fichero. La regla y los n están también en
`cohorts-2026-12-02.summary.json` → `analysis_rule`.

| Launchpad | n en el fichero | n en el análisis (< 7 d) | Excluidos (≥ 7 d) |
|---|---|---|---|
| pump-fun (muestra) | 9.758 | **9.598** | 160 |
| meteora-dbc | 11.744 | **11.694** | 50 |
| raydium-launchlab | 3.460 | **3.292** | 168 |
| stonkfun | 2.320 | **2.258** | 62 |
| letsbonk-fun | 1.139 | **1.139** | 0 |
| bags-fm | 820 | **789** | 31 |
| **Total** | **29.241** | **28.770** | 471 |

### Captura 2 (4-dic, scope pipeline, 546 llamadas de `capture`)

**Método**: `scripts/pipeline/capture-cohorts.ts run 2026-12-04 data/raw/snapshots/cohorts-2026-12-02.jsonl`, con el mismo
método que la captura 1 y con el presupuesto del pipeline (`data/raw/pipeline/ledger.jsonl`, pregunta `capture`). Los raw
están en `data/raw/pipeline/capture/`. Salida: `data/raw/snapshots/cohorts-2026-12-04.jsonl` (mismos campos que la captura 1)
y `cohorts-2026-12-04.summary.json`.
- **Ventana por launchpad, fija en tiempo absoluto**: [`pool_created_at` más reciente de ese launchpad en la captura 1 − 5 min,
  T0 + 5 min], con T0 = 2026-12-04T18:30:28Z. `pool_created_hour_min`/`max` se recalculan en cada petición, redondeados hacia
  fuera, para que los bordes no se muevan mientras dura la captura. Son unas 46,8–47,1 h según el launchpad.
- **pump-fun**: la población, en páginas de la ventana, se saca por duplicación y bisección (13 llamadas; una página vacía
  indica que se ha pasado del final). Se sortean `round(P × 500/13.339)` páginas sin reemplazo (`node:crypto`) y el sorteo se
  **guarda antes de pedirlas** (`pumpfun-sample-pages-2026-12-04.json`). Se piden en el orden del sorteo, y se ha comprobado
  que el orden del ledger coincide con el sorteo guardado.
- **Resto**: enumeración completa de la ventana, desde la página 1 hasta la primera con < 20 pools.
- Las filas cuyo `pool_id` ya está en la captura 1 no se escriben; se cuentan como **solapes**.
- Llamadas: **546** (todas 200), frente a ~487 estimadas con los ritmos de la captura 1. La diferencia viene de stonkfun
  (126 páginas frente a ~31 estimadas).

| Launchpad | n (nuevos) | Páginas | Solapes con la captura 1 | Duplicados dentro de la captura | Creados (min … max) | Ritmo (pools/h) captura 2 · captura 1 |
|---|---|---|---|---|---|---|
| pump-fun (muestra) | 2.827 | 147 de 3.921 (+13 de bisección) | 0 | 113 | 2026-12-02T19:44:32Z … 2026-12-04T18:08:09Z | ~1.664 · ~1.478 (estimados por páginas) |
| meteora-dbc | 3.750 | 189 | 15 | 3 | 19:52:48Z … 18:30:26Z | 80,4 · 69,6 |
| raydium-launchlab | 865 | 44 | 3 | 0 | 19:55:55Z … 18:30:34Z | 18,6 · 17,7 |
| letsbonk-fun | 192 | 10 | 2 | 0 | 20:00:59Z … 18:27:10Z | **4,1 · 39,6** |
| stonkfun | 2.505 | 126 | 1 | 4 | 19:57:40Z … 18:30:59Z | **53,8 · 12,6** |
| bags-fm | 328 | 17 | 2 | 0 | 20:07:57Z … 18:17:17Z | 7,1 · 3,2 |
| **Total** | **10.467** | | 23 | 120 | | |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Las dos capturas se pueden combinar porque la fracción de muestreo de pump-fun es la misma.** Captura 1: 500 de 13.339 páginas (3,7484 %); captura 2: 147 de 3.921 (3,7490 %). En las dos, cada pool de pump-fun entra con la misma probabilidad (~3,75 %), así que la unión es una muestra con esa misma fracción. Los otros 5 launchpads se enumeran enteros en las dos. | `cohorts-2026-12-02.summary.json` y `cohorts-2026-12-04.summary.json` → `pumpfun_sampling`; `pumpfun-sample-pages-2026-12-0{2,4}.json`. | Las cifras por launchpad se publican por separado (pump-fun es una muestra; el resto, la población), nunca sumadas como si todo fuera muestra. |
| [medido] **Sin doble conteo en la frontera**: hay 23 solapes por `pool_id`, todos dentro del margen de 5 min, y se descartan. Los pools del margen que no estaban en la captura 1 son **0** en los 6 launchpads. Ningún pool cae fuera de la ventana pedida (±1 min). | `summary.json` → `per_launchpad.*.overlap_previous`, `n_in_margin_not_in_previous`, `outside_window`. | [inferido] Regla para combinar: cada captura aporta los pools creados después del máximo de la anterior. Hoy esa regla no excluye ninguna fila. |
| [medido] **Los 113 duplicados de pump-fun** salen de 8 pares de páginas sorteadas que distan 1 o 2 entre sí (937/938, 1068/1070, 1073/1074, 1659/1660, 2501/2503, 2993/2994, 3675/3676, 3713/3714). En la captura 1 hubo 162 en 500 páginas. | Ledger del pipeline (páginas) + raw por número de secuencia. | [inferido] Las páginas se desplazan mientras entran pools nuevos en la ventana (el borde nuevo es T0 + 5 min). Por la misma razón, puede saltarse algún pool. Con un desplazamiento de 1–2 páginas sobre 3.921, el efecto en la probabilidad de inclusión es pequeño, pero no está medido. |
| [medido] **El ritmo de lanzamientos cambia mucho entre capturas**: letsbonk-fun pasa de 39,6 a 4,1 pools/h y stonkfun de 12,6 a 53,8. En letsbonk-fun, 2 páginas superan el `maxSpanMin` de la captura 1 (3 y 6; 659 y 801 min): se anotan, pero no se descartan, porque ese criterio servía para saltar la zona podada y dentro de una ventana de 2 días no hay poda. | `summary.json` → `created_min/max`, `n`, `pages_over_maxSpanMin`. | [inferido] Las curvas por launchpad mezclan cohortes con ritmos distintos. Hay que mostrar el n por cohorte. |
| [medido] **El reloj del sistema retrocede a veces** (hasta ~118 ms): hay 8 marcas del ledger fuera de orden en estas 546 llamadas. Así que **ordenar los raw por nombre no da el orden de las peticiones**; el orden real es el número de secuencia (`_NNNN_`). Los propios scripts no se ven afectados, porque guardan página y raw por fila a partir de la respuesta (10.467 de 10.467 filas coinciden con su raw). | `data/raw/pipeline/ledger.jsonl`, p. ej. `…T18:32:12.711Z` seguida de `…T18:32:12.593Z`. | — |

---

# Día 2 (2026-12-03): preguntas d, e, f y h

**Muestras (sin red, guardadas antes de pedir nada)**: `scripts/spike/dfh-sample.ts` →
`data/raw/spike/samples-2026-12-03.json`. Marco: `data/raw/snapshots/cohorts-2026-12-02.jsonl`, solo
pools con `captured_at − pool_created_at < 7 d` (28.770). Por launchpad, una permutación al azar
(`node:crypto randomInt`, Fisher–Yates) sin mints repetidos: **e = los 200 primeros, f = los 20 primeros,
d = los 10 primeros** (muestras anidadas: los tokens de d están también en f y en e, lo que permite cruzarlos).
Descarga: `scripts/spike/dfh-fetch.ts <fase>` (índice por llamada con petición, estado y raw en
`data/raw/spike/<q>/index-<fase>-*.json`). Análisis sin red: `scripts/spike/dfh-analyze.ts <fase>`.

## d. Holders: ¿hay datos del momento del lanzamiento? (90 llamadas de 100)

Abreviaturas: `HC(m)` = `/onchain/networks/solana/tokens/m/holders_chart?days=7`;
`TH(m)` = `/onchain/networks/solana/tokens/m/top_holders?holders=40`. Muestra: 10 tokens por launchpad
(60) para `HC` y los 5 primeros de cada launchpad (30) para `TH`. Resumen por token:
`d/summary.json` (índice `d/index-d-2026-12-03T18-05-29-544Z.json`).

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Los dos endpoints existen y responden en tokens pequeños: 90 de 90 con 200**, ningún 404. La doc los marca como **Beta**. `holders_chart` admite `days` = `7` ("all data", sin intervalos fijos), `30` (diario) o `max` (semanal). `top_holders` admite como mucho 40 holders en Solana. | Ledger: 90 llamadas con `question: "d"`, todas con status 200. Doc: docs.coingecko.com/reference/token-holders-chart-token-address y /reference/top-token-holders-token-address. | — |
| [medido] **`holders_chart` da solo el NÚMERO de holders en el tiempo** (`token_holders_list: [[timestamp, count], …]`), no su concentración. Puntos por token: de 0 a 26 (mediana 9) en 7 días, a intervalos irregulares de horas. **3 de 60 vienen vacíos** (`token_holders_list: []`, con 200): uno de meteora-dbc, uno de pump-fun y uno de raydium-launchlab. | `HC(5E7f3ycfzZQZ5g6MspsNnN9xc4uYjiLxDbrkUk1mBAGS)` → `d/2026-12-03T18-05-09-575Z_0001` (9 puntos, todos con count = 1). Vacíos: `HC(9A3wjABTVDzQ8LbziVmApKghsv37R92xFTXYuNwqeFER)` → `d/2026-12-03T18-05-18-037Z_0037`, `HC(7EfGo7X7h8pLaxR2LWhEtXMDM11eh7PvxYUFcxgApump)` → `d/2026-12-03T18-05-22-272Z_0056`, `HC(CzznoUVAsYrvEJFfKLq2p7YVjEwTsy1cVf1GYj8kJDK5)` → `d/2026-12-03T18-05-25-868Z_0073`. | — |
| [medido] **Primer timestamp frente a `pool_created_at`** (47 tokens con puntos y creados hace menos de 7 días, para que `days=7` no recorte el principio): el primer punto llega **en ≤ 1 h en 24 de 47** y **en ≤ 6 h en 32 de 47**. Ninguno es anterior a la creación. Diferencia mediana por launchpad: bags-fm 0,26 h · letsbonk-fun 0,51 h · meteora-dbc 1,18 h · raydium-launchlab 1,34 h · pump-fun 8,15 h · stonkfun 9,43 h. Máximo: **83,75 h** (pump-fun `8UdKdHHY…pump`, creado el 2026-11-26T22:57Z, primer punto el 2026-11-30T10:42Z). En 25 de 47, el primer punto vale 1 holder. | Ejemplos: `HC(AFdoRNvcg3m7qAsvhv3zcg8bUZftfys5ZQhcyENFrPKN)` (creado 03:42:59Z, primer punto 03:46:34Z) → `d/2026-12-03T18-05-10-643Z_0005`; `HC(8UdKdHHYwv3MHYtA6mJgJRgCMxLiDg2N5Y3pBoRQpump)` → `d/2026-12-03T18-05-23-085Z_0060`. Tabla completa en `d/summary.json` → `chart`. | [inferido] El número de holders **sí tiene histórico desde cerca del lanzamiento en la mitad de los tokens**, pero no en todos. En pump-fun y stonkfun, la mediana empieza 8–9 h tarde. Para tokens de más de 7 días habría que pedir `days=30`, que es diario, y no se ha probado. |
| [medido] **`top_holders` es una foto actual**: un solo `last_updated_at` por token (26 de 30 son del 2026-12-03; los demás, del 25-11, 28-11, 01-12 y 02-12) y ningún histórico. **En 19 de 30 tokens devuelve un único holder con ~100 %**. Es la cuenta de la curva, etiquetada `"LP"` en pump-fun, `"Pool Authority"` en bags-fm/meteora-dbc y **sin etiqueta (`null`)** en letsbonk-fun, raydium-launchlab y stonkfun. | `TH(5E7f3ycfzZQZ5g6MspsNnN9xc4uYjiLxDbrkUk1mBAGS)` (1 holder, "Pool Authority", 100 %) → `d/2026-12-03T18-05-09-896Z_0002`; `TH(9xPjbgyv5pzKS2tsvLS4JStUkqskbwRovNuTnHdoJza1)` (1 holder, "LP", 100 %) → `d/2026-12-03T18-05-20-192Z_0047`. | [inferido] Que la curva tenga el 100 % mientras hay compradores (según `HC`) apunta a cobertura incompleta del Beta. Como la cuenta de la curva no siempre está etiquetada, no se puede excluir de forma fiable para calcular la concentración. |
| [inferido] **La concentración de holders en el lanzamiento no se puede reconstruir hacia atrás con CoinGecko**: `top_holders` solo da la foto actual (y dominada por la curva), y `holders_chart` solo da el número de holders, no su reparto. Si la concentración es una señal, hay que capturarla en el momento (lo que exige ingesta casi en tiempo real) o calcularla on-chain. El número de holders sí puede usarse como señal temprana en ~la mitad de los tokens. | Filas anteriores. | Comprobar on-chain (RPC) los holders de algún token para medir la cobertura del Beta. |

## e. Graduación (34 llamadas de 100)

Abreviaturas: `PM(a1,…,a50)` = `/onchain/networks/solana/pools/multi/a1,…,a50`; `TP(m)` como en c.
Resumen: `e/summary.json` (índice `e/index-e-2026-12-03T18-07-02-504Z.json`), contraste con `TP` en
`e/tp-summary.json` (casos sorteados y guardados antes de pedir: `e/tp-cases.json`).

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Doc: `pools/multi` admite hasta 50 direcciones por llamada** ("Analyst plan or above"; el plan de esta clave sale como `"Other"`). **Funciona con 50**: 24 llamadas devuelven los **1.200 de 1.200** pools pedidos (200 por launchpad), y el dex de cada pool coincide con el del snapshot en los 1.200. | Doc: docs.coingecko.com/reference/pools-addresses. `PM(…)` de bags-fm (lote 0) → `e/2026-12-03T18-06-49-193Z_0001`; de pump-fun → `e/2026-12-03T18-06-55-920Z_0013`; las 24, seq 0001–0024 (4 por launchpad, en orden alfabético de launchpad). | — |
| [medido] **`launchpad_details` viene en los 1.200 pools** de curva (nunca `null`), con `graduation_percentage`, `completed`, `completed_at` y `migrated_destination_pool_address`. **Los 301 pools `completed: true` traen todos `completed_at` y dirección de destino, y `graduation_percentage: 100`**. Ninguno sin completar trae destino. (Megafilter, en cambio, no trae `launchpad_details`: es `null` en el snapshot.) | `e/summary.json` → `per_dex`. | — |
| [medido] **Coincide con `TP(mint)` en 10 de 10**: en todos, `TP` lista la curva y el pool de destino de `launchpad_details`. Destinos: pump-fun → `pumpswap`; bags-fm y meteora-dbc → `meteora-damm-v2`; raydium-launchlab, letsbonk-fun y stonkfun → `raydium`. Los 10 son graduados: se sortearon 2 graduados por launchpad (12) y de ellos 10 al azar. | `TP(4XHMfX9qrQx2zodkC4UtRLnwBPkgg4BTxSAqSb9epump)` → `e/2026-12-03T18-07-39-569Z_0001` … `TP(Az52gxY1jjethHRhwB7AnUZ8g3v7iqMrW5KkJ9nvsBfg)` → `e/2026-12-03T18-07-42-021Z_0010`. | [medido] En 4XHMfX9q…, `TP` trae además **otros 2 pools `pump-fun`** (`4KSQvhAJ…`, `5SL5mauJ…`). [inferido] Seguramente son tokens emparejados contra este como quote. **Detectar la graduación por "tiene un pool en otro dex" daría falsos positivos**: usar `launchpad_details`. |
| [medido] **Tasa de graduación** (`completed: true` / n, medida el 2026-12-03T18:07Z, con pools de 22–190 h de edad): **pump-fun 2/200 (1,0 %)** · **letsbonk-fun 3/200 (1,5 %)** · **stonkfun 4/200 (2,0 %)** · **raydium-launchlab 5/200 (2,5 %)** · **bags-fm 110/200 (55,0 %)** · **meteora-dbc 177/200 (88,5 %)**. | `e/summary.json` → `per_dex.*.completed`. | — |
| [medido] **En bags-fm y meteora-dbc la "graduación" es casi instantánea**: `completed_at − pool_created_at` es ≤ 0,1 h en los 110 de bags-fm, y ≤ 0,44 h en 172 de 177 en meteora-dbc (71 a 0 h; el máximo es 14,41 h). En los otros cuatro hay pocos casos: pump-fun 0,06 h y 68,58 h; raydium-launchlab de 0,04 a 20,36 h; stonkfun de 0,01 a 4,07 h; letsbonk-fun de 0 a 1,04 h. | `e/summary.json` → `per_dex.*.time_to_graduation_h`. | [inferido] En bags-fm y meteora-dbc, "graduado" no significa lo mismo que en pump-fun: probablemente son curvas que se llenan en el mismo bloque (compra del creador o bundle) o configuraciones con umbral bajo. **La graduación no es comparable entre launchpads como señal**, y en esos dos tampoco discrimina (es casi constante). Sin comprobar on-chain. |
| [medido] **Valores anómalos de `graduation_percentage`, solo en pump-fun**: **25 de 200 negativos** (de −125,94 a −0,09) y **15 de 200 `null`** (con `launchpad_details` presente y `completed: false`). Ninguno por encima de 100 en ningún launchpad, y ningún 100 sin `completed`. En los otros cinco launchpads, 0 anómalos. | `PM(…)` pump-fun lote 0 → `e/2026-12-03T18-06-55-920Z_0013`: `GYUfXfLQMXWix1iGkC3QnvSaWHtWs5Zm7dqQuuuV22xp` (−2,83), `p98ijzqGTp1GX9kppyBC29umY4gckrVhdZ4zaQZ3e8C` (−15,9), `DBZ6sazacuYYPrTcoZc7Js9Qn5LUtXM7zYmQ4mVTh8b` (`null`). Lista completa en `e/summary.json` → `pools`. | [inferido] Los negativos tienen reservas de $1 a $1.287, por debajo de los ~$1.600 de una curva recién creada: parece una fórmula `(reserva − inicial)/(objetivo − inicial)` que sale negativa cuando la curva baja de su nivel inicial. **No usar `graduation_percentage` de pump-fun como señal sin acotarlo**. |
| [inferido] La censura casi no afecta a la tasa de graduación, porque casi todas ocurren en la primera hora. En pump-fun, raydium-launchlab y stonkfun hay graduaciones tardías (68,58 h y 20,36 h), así que los pools con < 3 días (mediana de edad de letsbonk-fun: 38 h) pueden graduarse después. Para la tasa final, tratarla como evento con censura igual que la supervivencia. | `e/summary.json` → `per_dex.*.age_h_*`. | — |

## f. Variabilidad de las señales de token info (120 llamadas de 150)

Abreviatura: `TI(m)` como en c. Muestra: 20 tokens por launchpad (120), los 20 primeros de la permutación de e.
Resumen por launchpad y por token: `f/summary.json` (índice `f/index-f-2026-12-03T18-09-32-299Z.json`).
Raw: `f/2026-12-03T18-08-48-822Z_0001` … `f/2026-12-03T18-09-32-299Z_0120` (20 por launchpad, en orden alfabético de launchpad).
**Todos los campos de `TI` son el valor actual** (leído el 2026-12-03 entre 18:08 y 18:09Z, con tokens de 1 a 8 días): ninguno trae la fecha a la que corresponde, salvo `holders.last_updated`.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **`mint_authority` y `freeze_authority` solo toman 2 valores: el texto `"no"` (79 de 120) o `null` (41 de 120). Ninguno vale `"yes"`** ni otro texto. La doc solo dice `string \| null`, sin enumerar los valores. Los dos campos son `null` a la vez en los 41 casos. Por launchpad, `"no"`/`null`: bags-fm 20/0 · meteora-dbc 19/1 · raydium-launchlab 17/3 · pump-fun 14/6 · letsbonk-fun 6/14 · stonkfun 3/17. | `TI(5E7f3ycfzZQZ5g6MspsNnN9xc4uYjiLxDbrkUk1mBAGS)` (`"no"`) → `f/2026-12-03T18-08-48-822Z_0001`; `TI(F71UjjnSQUwpY6byFcWyvsk1Ld6jwA7H4w8zYaKUbonk)` (`null`) → `f/2026-12-03T18-08-55-900Z_0021`; `TI(7GPh55WPLoRnBqifYa6zPpHajbPjU9nBxUdEJ2LhUhTM)` (`null`) → `f/2026-12-03T18-08-56-463Z_0023`. Doc: docs.coingecko.com/reference/token-info-contract-address. | [inferido] `null` = "sin analizar", no "activa": 36 de los 41 tienen también `developer_address: null`. **Comprobar contra RPC** si alguno tiene autoridad activa (pendiente; es el contraste con la cadena de CLAUDE.md). |
| [inferido] **Mint y freeze authority activas: 0 % en los 6 launchpads (0 de 79 con valor). La señal no discrimina en ninguno**: los launchpads revocan ambas autoridades al crear el token. Como mucho, distinguirá tokens creados fuera de un launchpad. | Fila anterior. | — |
| [medido] **`is_honeypot` vale `"unknown"` en los 120** (texto, nunca booleano). **`gt_verified` es `false` en los 120** y **`coingecko_coin_id` es `null` en los 120**. `is_nsfw` es `true` en 1 de 120. **No discriminan.** | `f/summary.json` → `per_dex.ALL`. | — |
| [medido] **`gt_score` sí varía** (44 valores distintos en 120; mediana 23,9; de 9,35 a 61,56). Medianas por launchpad: bags-fm 35,1 · meteora-dbc 24,7 · pump-fun 21,8 · letsbonk-fun 21,8 · raydium-launchlab 21,8 · stonkfun 13,7. Pero sus componentes `transaction` y `creation` valen **0 en 119 de 120**, así que la nota sale de `pool` (liquidez), `info` (metadatos) y `holders`. | `f/summary.json` → `rows[].gt_score_details`. | [inferido] **`gt_score` es un valor actual**: depende de la liquidez y los holders de hoy. No es una señal del lanzamiento, salvo que se capture en el momento. |
| [medido] **Metadatos de redes y web** (% con valor): Twitter 69,2 % (bags-fm 80 · letsbonk-fun 85 · raydium-launchlab 75 · stonkfun 65 · pump-fun 60 · meteora-dbc 50); web 38,3 % (raydium-launchlab 75 · bags-fm 50 · meteora-dbc 35 · pump-fun 35 · stonkfun 20 · letsbonk-fun 15); descripción 55 %; imagen 81,7 % (meteora-dbc solo 25 %); Telegram 0,8 %; Discord 0 %. | `f/summary.json` → `per_dex.*.pct_*`. | [inferido] Varían entre tokens y probablemente vienen del metadata URI fijado al crear el token, así que serían **candidatas a señal del lanzamiento**. Pero es un valor actual sin fecha: no está medido que no cambien después. |
| [medido] **`categories`**: `"Pump Fun"` en 15 de 20 tokens de pump-fun, pero también en 2 de bags-fm, 2 de raydium-launchlab y 1 de letsbonk-fun. | `f/summary.json` → `rows`. | [inferido] Es una clasificación de GeckoTerminal, no el launchpad real: **no usarla para asignar launchpad** (usar el dex del pool). |
| [medido] **Holders en `TI`** (`holders.count`, `distribution_percentage.top_10`, `last_updated`): son actuales (105 de 120 actualizados el 2026-12-03). `top_10` ≥ 99,9 % en 81 de 120, y `count` es `null` en 9. **`developer_holding_percentage`**: `"0.0"` en 60, > 0 en 22 y `null` en 38. | `f/summary.json` → `per_dex.*.holders_*`, `developer_*`. | [inferido] Concentración y tenencia del desarrollador actuales, no del lanzamiento (igual que en d). La que salga > 0 hoy puede ser una señal de "el desarrollador no ha vendido", pero no de cómo empezó. |

## h. Coste por token y estabilidad del OHLCV (80 llamadas de 150: 40 el día 2 y 40 en la lectura 1)

`h` se ha añadido a `SUB_BUDGETS` con 150 (`scripts/lib/cg.ts`), con su test (`tests/cg.test.ts`,
"h sub-budget is 150 and aborts at 150"). Con `h: 149` el test falla (comprobado). Resumen: `h/summary.json`
(índice `h/index-h-2026-12-03T18-10-40-477Z.json`).

### `/key` (segunda lectura del día)

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] A las 18:10:42Z, `current_total_monthly_calls: 2223` y **`current_remaining_monthly_calls: 497.777`**. El ledger tenía **2.227 líneas** (2.226 × 200 y 1 × 400), así que la diferencia es de −4 frente a las líneas y de −3 frente a las respuestas 200. En la lectura de las 17:37Z era de −1 frente a las 200. | `GET /key` → `meta/2026-12-03T18-10-42-019Z_0001`. | [inferido] Si `/key` no cuenta (2 lecturas anteriores en el ledger), sobra todavía 1 crédito que no aparece. Puede ser retraso del contador. Para el coste se usa la cifra de `/key`, que es más conservadora que el ledger. |

### Coste real por token

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Coste por unidad, sacado del ledger**: enumerar en megafilter **0,052 llamadas/pool** (snap: 1.525 llamadas para 29.419 pools vistos, duplicados incluidos) · graduación en `pools/multi` **0,02/pool** (24 para 1.200) · token info **1/token** (120 para 120) · OHLCV hour **1/pool** (40 para 40; pools de ≤ 3 días, y una llamada cubre ≤ 1.000 h) · `holders_chart` 1/token · `top_holders` 1/token. OHLCV day: **1/pool** desde el lanzamiento hasta hoy (medido en c). | Ledger (`question` = snap, e, f, h, d); `h/summary.json` → `cost.unit_costs`. | — |
| [inferido] **Coste por token para reunir graduación + OHLCV day y hour de la curva + OHLCV day y hour del destino (si gradúa) + token info**, con la tasa de graduación medida en e: pump-fun **3,09** · letsbonk-fun 3,10 · stonkfun 3,11 · raydium-launchlab 3,12 · bags-fm **4,17** · meteora-dbc **4,84** llamadas/token. Con la mezcla del snapshot (28.770 pools, 41 % meteora-dbc), la media es **3,84**. | `h/summary.json` → `cost.cost_per_token`. | No incluye holders (d): +1 por token si se quiere el número de holders. |
| [inferido] **Muestra viable con los créditos del mes**: 497.777 restantes × 0,7 (30 % de margen) = **348.443 créditos utilizables**. Con **una sola pasada** al final del seguimiento (el OHLCV day/hour cubre toda la vida del pool): **~90.700 tokens**. Si el OHLCV de la curva se volviera a descargar a diario durante 12 días: **~13.500 tokens**. | `h/summary.json` → `cost.viable_tokens_*`. | Si las velas cambian hacia atrás (ver estabilidad, abajo), la pasada final da el dato más completo y además es la más barata. pump-fun está muestreado en el snapshot: su población es de ~1.500 pools/h, así que no se puede seguir entero. |

### Estabilidad del OHLCV: descarga del día 0

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Lista sorteada y guardada antes de pedir nada**: `data/raw/spike/h/ohlcv-stability-pools.json`, con 40 pools creados el 2026-12-01 o el 2026-12-02 (`pool_created_at` en [2026-12-01T00:00Z, 2026-12-03T00:00Z)): 20 de pump-fun y 4 de cada uno de los otros 5 launchpads, con el mismo marco (< 7 d en `captured_at`). | `scripts/spike/dfh-sample.ts`. | — |
| [medido] **Día 0** (2026-12-03, 18:10Z): `OH(addr, hour, limit=1000)` responde 200 en los 40, y **ninguno viene vacío**. Velas por pool: 1 en 30, 2 en 3, 3 en 5, 4 en 1, 5 en 1. La primera vela cae siempre en la hora de creación (de −0,96 a 0 h respecto a `pool_created_at`). Por pool se guardan el número de velas, la primera, la última y el volumen sumado. | `OH(94ctRhbgBWz1hMNXa4YCtqR4hgovdGsMqZuDLHgUahTr, hour, limit=1000)` → `h/2026-12-03T18-10-26-261Z_0001` … `h/2026-12-03T18-10-40-476Z_0040`; `h/summary.json` → `ohlcv_baseline`. | **Mañana (lo hace Alejandro, no este script)**: volver a descargar los 40 y comparar velas y volúmenes con el día 0 para medir las velas retroactivas (como la de `H2Lh93nG…` en c). |

### Lectura 1 (4-dic)

Descarga: `scripts/spike/dfh-fetch.ts h` sin cambios, con la misma lista y los mismos parámetros que el día 0
(**40 llamadas, 40 × 200**; `h` pasa de 40 a 80 de 150). Índice: `h/index-h-2026-12-04T18-02-02-862Z.json`.
Comparación sin red: `scripts/spike/h-stability-compare.ts <lecturaA> <lecturaB>`, que se reutiliza para las lecturas 2 y 3
(p. ej. `2026-12-03 2026-12-08`). Resultado: `h/stability-2026-12-03T18-10-40-477Z-vs-2026-12-04T18-02-02-862Z.json`.
El script clasifica cada vela como retroactiva (no estaba en A y su hora ya había acabado al leer A), nueva en la hora abierta de A,
posterior a A, cambiada (O/H/L/C/V, comparación exacta) o desaparecida. Probado con una lectura falsa manipulada
(1 vela de cada clase): detecta las 4.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Nada cambió en ninguna vela.** Entre el día 0 (2026-12-03, 18:10:26–18:10:40Z) y la lectura 1 (2026-12-04, 18:01:50–18:02:02Z): **0 velas retroactivas, 0 velas con O/H/L/C/V distintos y 0 velas desaparecidas**, tanto en pump-fun (20 pools) como en el resto (20). El `ohlcv_list` es idéntico en los 40 (comprobado también comparando el JSON completo, y `meta` tampoco cambia). En total se comparan 60 velas; en la lectura 1 su hora había acabado hace entre 37 y 87 h (entre ~13 y ~63 h en el día 0). | `OH(94ctRhbgBWz1hMNXa4YCtqR4hgovdGsMqZuDLHgUahTr, hour, limit=1000)` → día 0 `h/2026-12-03T18-10-26-261Z_0001`, lectura 1 `h/2026-12-04T18-01-50-440Z_0001` … `h/2026-12-04T18-02-02-862Z_0040`; `stability-…json` → `groups`. | — |
| [medido] **Velas nuevas posteriores a la línea base: 0** en los 40 pools, tampoco en la hora que estaba abierta al leer el día 0. Ninguno de los 40 operó en esas ~24 h. | `stability-…json` → `groups.*.new_after_A`, `new_in_open_hour_at_A`. | Como no hubo actividad, la prueba no puede ver si las operaciones **recientes** se indexan tarde: solo mide velas de 13 a 87 h. |
| [medido] **`deathOf` con margen 0** (solo las velas del propio pool: sin destino de graduación ni otros pools), **con la regla vigente** (censura en T = h\*, `no_info` aparte; regenerado sin red el 5-dic). **Cada lectura con su propia ventana**: cambia status o T en **27 de 40** (pump-fun 15 de 20; resto 12 de 20): 22 pasan de censurado a muerto (pump-fun 13, resto 9) y 5 de `no_info` a muerto (pump-fun 2, resto 3). Los 2 que siguen censurados (pump-fun `CYK5F9g7…`, stonkfun `99k54ZdY…`) no cambian: T = h\* en las dos lecturas. En los 27, `h*` es el mismo. En el día 0 hay 11 muertos, 24 censurados y 5 `no_info`; en la lectura 1, 38 muertos y 2 censurados. **Con la lectura 1 recortada a la ventana del día 0**: cambia en **0 de 40**. Corrección: la versión anterior de esta fila decía 29 de 40 (27 a muerto y 2 censurados con T mayor), calculada con la regla de censura anterior (T = lastObservedHour + 1). El resto del fichero (clases de velas) no cambia. | `stability-…json` → `rows[].death` (`A`, `B`, `B_cut_to_A`), `groups.*.death_changed_*`. | [inferido] Los 27 cambios se deben solo a que la ventana de 48 h se completa al pasar un día, no a cambios en los datos. Es el comportamiento esperado de la censura. |
| [inferido] **Qué margen sugiere**: en la franja de 13 a 87 h después de cada vela, ningún dato cambió, así que esta lectura **no pide margen (0 h) para velas de hasta ~3,6 días**. | Filas anteriores. | — |
| [inferido] **Por qué con una sola lectura todavía no se puede fijar**: (1) la única vela retroactiva que conocemos (`H2Lh93nG…`, § c recheck) apareció entre **6,7 y 7,7 días** después de que acabara su hora (vacía el 2026-12-02 a las 19:28Z, presente el 2026-12-03 a las 17:52Z; vela de 2026-11-26T01:00Z). La lectura 1 solo llega a 87 h (~3,6 días), así que no cubre ese plazo. (2) Aquella vela apareció cuando el pool ya estaba podado de megafilter (~7 días): si la reindexación va ligada a la poda, solo se verá en lecturas posteriores a los 7 días. (3) Con 0 casos en 40 pools, la cota superior al 95 % (regla del 3) sigue siendo de ~7,5 % de pools afectados. (4) Sin actividad nueva, no se mide el retraso de la indexación reciente. | § c (recheck), `c/2026-12-02T19-28-23-725Z_0021` y `c/2026-12-03T17-52-08-807Z_0006`. | Si el retraso real es de ~7 días, un margen de 7 días se comería buena parte de los horizontes de 7 d y 14 d en las cohortes recientes. Una alternativa es descargar en una pasada final tardía (ver coste, arriba), pero **la decisión es de Alejandro**. |

### Lectura 2 (9-dic; prevista para el 8-dic)

Descarga: `dfh-fetch.ts h pipeline` (scope `pipeline`, pregunta `stability`), misma lista y mismos parámetros que el día 0:
**40 llamadas, 40 × 200**, de 18:50:01Z a 18:50:13Z del 2026-12-09 (`stability` pasa a 60 de 300 en el ledger del pipeline).
Índice: `pipeline/stability/index-h-2026-12-09T18-50-13-036Z.json`. Comparación sin red: `h-stability-compare.ts 2026-12-03 2026-12-09`.
Resultado: `h/stability-2026-12-03T18-10-40-477Z-vs-2026-12-09T18-50-13-036Z.json` (margen 0). Al hacerse un día tarde, los pools
tienen en la lectura entre **~168 y ~209 h** (7,0–8,7 días desde `pool_created_at`): todos han pasado ya la poda de ~7 días.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Nada cambió en ninguna vela del día 0.** Frente al día 0: **0 velas retroactivas, 0 con O/H/L/C/V distintos y 0 desaparecidas** en los 40 pools (pump-fun 20, resto 20). Se comparan las mismas 60 velas que en la lectura 1; en la lectura 2 su hora había acabado hace entre **~158 y ~208 h**. | `OH(94ctRhbgBWz1hMNXa4YCtqR4hgovdGsMqZuDLHgUahTr, hour, limit=1000)` → día 0 `h/2026-12-03T18-10-26-261Z_0001`, lectura 2 `pipeline/stability/2026-12-09T18-50-01-563Z_0001` (resto: `…_0001` … `…_0040`); `stability-…json` → `groups`. | — |
| [medido] **Velas nuevas posteriores al día 0 (`new_after_A`): 4 en 2 pools.** pump-fun `AWMTAB5E…`: 3 velas el 2026-12-05 a las 13:00, 14:00 y 15:00Z ($5,35, $268,53 y $101,95). stonkfun `5Vot6pXa…`: 1 vela el 2026-12-04 a las 18:00Z ($0,008). Ninguna en la hora abierta del día 0. | `stability-…json` → `groups.*.new_after_A`, `rows[].after_A`. | Son horas posteriores al día 0, así que el script no las cuenta como retroactivas. |
| [medido] **`deathOf`** (margen 0, solo velas del propio pool). **Con la lectura 2 recortada a la ventana del día 0: `death_changed_same_window` = 0 de 40.** Cada lectura con su propia ventana: cambia en **29 de 40** (pump-fun 16, resto 13), y los 29 son censuras que se resuelven al tener más horas: 24 pasan de censurado en T = h\* a muerto en T = h\* + 1, y 5 de `no_info` a muerto en T = 0 (h\* = −1). En los 29, `h*` es el mismo. Los 11 muertos del día 0 no cambian. Día 0: 11 muertos, 24 censurados, 5 `no_info`; lectura 2: 40 muertos. `AWMTAB5E…` (muerto en T = 0) tiene 2 reviviscencias por las velas del 5-dic. | `stability-…json` → `rows[].death` (`A`, `B`, `B_cut_to_A`), `groups.*.death_changed_*`, `death_status_*`. | — |
| [inferido] **Cota (regla de tres)**: 0 pools con velas retroactivas o cambiadas de 40 → como mucho **~7,5 % de pools afectados** (3/40, 95 %). Son los mismos 40 pools que la lectura 1, así que la cota no mejora al juntar las dos lecturas. | Filas anteriores. | — |
| [inferido] **Qué dice del margen**: ahora las velas llegan a ~158–208 h tras acabar su hora y todos los pools están ya podados de megafilter, que es el plazo (6,7–7,7 días) y la situación en que apareció la vela retroactiva de `H2Lh93nG…` (§ c). En esta muestra no se repite. Esta lectura no pide margen; el margen provisional sigue en 0 y **la decisión es de Alejandro**. | Filas anteriores; § c (recheck). | La lectura 3 (11-dic) lleva los 40 pools a ≥ 8,75 días. |

**Próxima lectura (mismos 40 pools y mismos parámetros, 40 llamadas)**:
- **Lectura 3, 11-dic**: entre ~8,75 y ~10,75 días, todos ya podados de megafilter.

`dfh-fetch.ts h pipeline` (scope pipeline, pregunta `stability`), y luego `h-stability-compare.ts 2026-12-03 2026-12-11` (frente al día 0) y `h-stability-compare.ts 2026-12-09 2026-12-11` (frente a la lectura 2).

### Sonda de indexación reciente (día 0, 4-dic; scope pipeline, 10 llamadas de `stability`)

La lectura 1 no vio actividad nueva, así que no podía medir si las operaciones **recientes** se indexan tarde. Para eso,
`scripts/pipeline/recent-probe.ts sample data/raw/snapshots/cohorts-2026-12-04.jsonl` sortea (`node:crypto`) 5 pools de
pump-fun y 5 del resto, de entre los creados en las 2 h anteriores al sorteo (candidatos: 180 de pump-fun y 295 del resto).
La lista se guarda **antes de pedir nada** en `data/raw/pipeline/stability/recent-pools.json`.
`recent-probe.ts fetch` descarga `OH(addr, hour, limit=1000)` de los 10.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] Día 0 (2026-12-04, ~18:37Z): **10 de 10 con 200, ninguno vacío**. Velas: 1 en 8 pools y 2 en 2 (pump-fun `CoRFgMiG…` y `DS9eewRn…`). Los 10 son 5 de pump-fun, 4 de meteora-dbc y 1 de raydium-launchlab. | Índice `pipeline/stability/index-recent-2026-12-04T18-37-04-588Z.json`; raw `pipeline/stability/2026-12-04T18-37-0*`. | Relectura del 5-dic: abajo. |

#### Relectura de la sonda (5-dic; 10 llamadas de `stability`, que pasa a 20 de 300)

`recent-probe.ts fetch` sin cambios (misma lista, mismos parámetros): **10 llamadas, 10 × 200**, de 18:57:20Z a 18:57:23Z
(~24,3 h después del día 0). Índice: `pipeline/stability/index-recent-2026-12-05T18-57-23-467Z.json`.
`h-stability-compare.ts` acepta ahora un tercer parámetro con la lista de pools (por defecto, la de los 40) y escribe el resultado
junto a esa lista:
`h-stability-compare.ts <index-recent día 0> <index-recent 5-dic> data/raw/pipeline/stability/recent-pools.json`.
Resultado: `pipeline/stability/stability-2026-12-04T18-37-04-588Z-vs-2026-12-05T18-57-23-467Z.json`.
Cuando el pool se creó en la misma hora de la lectura (no hay ninguna hora completa observada), `deathOf` no está definido.
El script lo marca como `no_complete_hour` en lugar de llamarlo (1 caso: meteora-dbc `J4m9WZ1n…`, creado a las 18:10:46Z y leído a las 18:37:04Z).

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Ninguna vela retroactiva y ninguna cambiada.** El día 0 había 12 velas: 9 de horas ya terminadas al leer (que acababan entre ~0,6 y ~1,6 h antes) y 3 de la hora en curso (18:00Z: `CoRFgMiG…`, `DS9eewRn…` y `J4m9WZ1n…`). En la relectura: **0 velas nuevas en horas ya terminadas el día 0, 0 velas nuevas en la hora que estaba en curso, 0 velas con O/H/L/C/V distintos y 0 desaparecidas**, tanto en pump-fun (5) como en el resto (5). En 9 de los 10 pools el `ohlcv_list` es idéntico al del día 0. | `OH(CoRFgMiGfynusE8hjgQKHjDbCkBsW8JaqkZJTBZgwNED, hour, limit=1000)` → día 0 `pipeline/stability/2026-12-04T18-37-00-317Z_0003`, relectura `pipeline/stability/2026-12-05T18-57-21-342Z_0003` (resto: `…_0001` … `…_0010` de cada lectura); `stability-…json` → `groups`. | — |
| [medido] **1 vela nueva posterior al día 0**: pump-fun `CoRFgMiG…`, vela de 2026-12-04T19:00Z (empieza ~0,4 h después de la lectura del día 0), con $4,57 de volumen. Es actividad normal, no indexación tardía. | `stability-…json` → `rows[2].after_A`. | — |
| [medido] **`deathOf`** (margen 0, solo velas del propio pool), cada lectura con su ventana: día 0 = 6 censurados, 3 `no_info` y 1 `no_complete_hour`; relectura = 7 censurados y 3 `no_info`. Cambia en 2 de 10: `CoRFgMiG…` pasa de `no_info` a censurado en T = 2 (por la vela de las 19:00Z) y `J4m9WZ1n…` pasa de `no_complete_hour` a `no_info`. **Con la relectura recortada a la ventana del día 0: cambia en 0 de 10.** | `stability-…json` → `rows[].death`, `groups.*.death_changed_*`. | — |
| [inferido] **No se ve indexación tardía de lo reciente**: ninguna de las 9 velas que acababan de cerrar (de 0,6 a 1,6 h) ni las 3 de la hora en curso cambió en 24 h, y no apareció ninguna en horas ya pasadas. Esto no pide margen para las velas de más de ~0,6 h. | Filas anteriores. | n = 10 pools: con 0 casos, la cota superior al 95 % (regla del 3) es de ~30 % de pools afectados. No mide velas de menos de ~0,6 h, ni el plazo de ~7 días de § c (eso lo miden las lecturas 2 y 3). |
