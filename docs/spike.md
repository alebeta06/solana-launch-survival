# Spike día 1 — viabilidad de los datos (preguntas a, b, g)

Ejecutado el 2026-12-02 entre 18:48 y 18:56 UTC. Todas las llamadas pasaron por
`scripts/lib/cg.ts` (ledger en `data/raw/spike/ledger.jsonl`). Este documento cubre solo a, b y g;
c, d, e, f y h quedan pendientes.

**Convenciones**
- **[medido]**: sale directamente de una respuesta guardada. **[inferido]**: es una interpretación
  de lo medido; puede estar equivocada.
- Cada fila cita la petición exacta (path+query, sin auth) y el fichero raw que la sostiene, por su
  prefijo `<carpeta>/<timestamp>_<seq>` relativo a `data/raw/spike/` (único; comprobar con
  `ls data/raw/spike/<prefijo>_*`). Los ficheros raw no se suben al repo (`data/raw/` está en `.gitignore`).
- Abreviatura: `MF(...)` = `/onchain/pools/megafilter?networks=solana&dexes=...&sort=pool_created_at_desc&...&page=N`
  (el orden de los parámetros en la petición real es: networks, dexes, sort, [filtros], page).
- Scripts: `scripts/spike/a-dexes.ts`, `b-megafilter.ts` (log de cada llamada en
  `data/raw/spike/b/results.jsonl`), `b-analyze.ts` y `g-reserve.ts` (sin red), `g-frame.ts`.

**Llamadas gastadas** (ledger): a = 2 · b = 193 · g = 73 · meta = 1 → **269 de 3.000**. Estados:
268 × 200 y 1 × 400 (en a). Ningún 401/403/429.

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
