# La forma obvia frente a la forma correcta (día 4, 2026-12-05)

Pieza central del proyecto (`CLAUDE.md` § Alcance): sobre los mismos tokens, se compara lo que vería quien hiciera la idea del
listing tal cual con lo que se puede medir de verdad.
- **(b) Ahora**: qué lista megafilter según la edad de los pools, y cómo se ve "vivo" en su cola de 30 días. 150 llamadas.
- **(a) Diseño** de la matriz "vivo por reserva" frente a "vivo por actividad sostenida" en la descarga final. Sin llamadas.

**Convenciones** (las de `spike.md`): **[medido]** sale directamente de una respuesta guardada; **[inferido]** es una
interpretación. Los prefijos raw son relativos a `data/raw/pipeline/` (`ls data/raw/pipeline/<prefijo>_*`); `data/raw/` no está en el repo.
`MF(dex, min, max, page)` = `/onchain/pools/megafilter?networks=solana&dexes=<dex>&sort=pool_created_at_desc&pool_created_hour_min=<min>&pool_created_hour_max=<max>&page=<page>`.
`PM(...)` = `/onchain/networks/solana/pools/multi/<a1,…,a50>`. `OH(addr)` = `/onchain/networks/solana/pools/<addr>/ohlcv/hour?limit=1000`.

**Script**: `scripts/pipeline/naive.ts count | sample | fetch | analyze` (scope pipeline, pregunta `naive`, tope propio de 300 por
encima del subpresupuesto de 1.000). Salidas en `data/raw/pipeline/naive/`: `naive-counts.json`, `naive-sample.json`,
`naive-fetch.json` y `naive-summary.json`.

**Llamadas** (ledger `data/raw/pipeline/ledger.jsonl`, pregunta `naive`): count 82 · sample 12 · fetch 56 (`PM` 2 + destinos 1 + `OH` 53)
= **150**, todas 200.

---

## (b) Ahora: lo que ve quien hace la idea del listing tal cual

### Cuántos pools lista megafilter según la edad

**Método**: T0 = 2026-12-05T19:01:31.521Z. Para la edad *a* (1, 7, 14 y 30 días), la ventana es
`pool_created_at` ∈ [T0 − (a+1)·24 h − 5 min, T0 − a·24 h + 5 min], es decir, 24 h y 10 min, fija en tiempo absoluto.
`pool_created_hour_min`/`max` se recalculan en cada petición y se redondean hacia fuera, igual que en la captura 2.
Para contar: se pide la página 1, después se va duplicando desde la 2 hasta dar con una vacía, y se biseca. El total es n = 20·(P − 1) + |página P|, donde P es la última página no vacía.
**En las 8 ventanas, 0 pools caen fuera de la ventana**, ninguna última página está llena y todas las páginas comprobadas después de P vienen vacías.

| Launchpad | Edad | n listados | Última página (n) | Evidencia (última página · siguiente vacía) |
|---|---|---|---|---|
| pump-fun | 1 d | **39.509** | 1976 (9) | `naive/2026-12-05T19-01-43-934Z_0019` · `naive/2026-12-05T19-01-45-802Z_0022` |
| pump-fun | 7 d | **4.553** | 228 (13) | `naive/2026-12-05T19-01-50-393Z_0036` · `naive/2026-12-05T19-01-50-851Z_0038` |
| pump-fun | 14 d | **559** | 28 (19) | `naive/2026-12-05T19-01-53-554Z_0046` · `naive/2026-12-05T19-01-53-970Z_0048` |
| pump-fun | 30 d | **216** | 11 (16) | `naive/2026-12-05T19-01-56-430Z_0056` · `naive/2026-12-05T19-01-55-735Z_0054` |
| meteora-dbc | 1 d | **1.990** | 100 (10) | `naive/2026-12-05T19-02-01-254Z_0068` · `naive/2026-12-05T19-02-01-870Z_0070` |
| meteora-dbc | 7 d | **51** | 3 (11) | `naive/2026-12-05T19-02-02-983Z_0074` · `naive/2026-12-05T19-02-02-710Z_0073` |
| meteora-dbc | 14 d | **119** | 6 (19) | `naive/2026-12-05T19-02-04-572Z_0079` · `naive/2026-12-05T19-02-04-765Z_0080` |
| meteora-dbc | 30 d | **2** | 1 (2) | `naive/2026-12-05T19-02-04-993Z_0081` · `naive/2026-12-05T19-02-05-254Z_0082` |

Ejemplo de petición: `MF(pump-fun, 719.9234, 744.0902, 11)` → `naive/2026-12-05T19-01-56-430Z_0056`. Todas las sondas con su
path+query y raw: `naive-counts.json` → `windows[].probes`.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Lo que lista megafilter de un día de lanzamientos se hunde con la edad.** pump-fun: 39.509 (1 d) → 4.553 (7 d) → 559 (14 d) → 216 (30 d). meteora-dbc: 1.990 → 51 → 119 → 2. | Tabla anterior; `naive-counts.json`. | — |
| [inferido] **Si cada día lanzara lo mismo que el día de 1 d**, megafilter listaría a los 30 d el **0,55 %** de los pools de pump-fun (216 / 39.509) y el **0,10 %** de los de meteora-dbc (2 / 1.990). A 7 d: 11,5 % y 2,6 %; a 14 d: 1,4 % y 6,0 %. | Cocientes de la tabla. | Son días de calendario distintos, y el ritmo de lanzamientos cambia mucho de un día a otro (spike.md § snapshot, captura 2), así que es una aproximación del orden de magnitud, no una tasa. |
| [medido] **En meteora-dbc la caída no es monótona**: hay menos pools a 7 d (51) que a 14 d (119). | Tabla anterior. | [inferido] Lo que megafilter conserva pasados los ~7 días no depende solo de la edad. El criterio sigue sin conocerse (spike.md § b). |
| [medido] **Coincide con la poda de ~7 días medida el día 1**: el 2-dic, pump-fun tenía 41.429 pools a 24–48 h y 1.919 a 192–216 h (spike.md § b). Hoy, 39.509 a 24–48 h. | spike.md § b; fila anterior. | — |

### La cola de 30 días: ¿qué parece vivo? (pump-fun: 99 de los 100 sorteados)

**Muestra**: se enumeraron las ventanas de 30 d de los dos launchpads (pump-fun: 11 páginas, 216 pools; meteora-dbc: 1 página, 2 pools;
0 duplicados). Se sortearon **100 de los 218** (unión de las dos ventanas; `node:crypto`, Fisher-Yates), y la lista se guardó en
`naive/naive-sample.json` (2026-12-05T19:02:39.880Z) **antes** de pedir nada más. El sorteo dio **99 de pump-fun y 1 de meteora-dbc**.
Los 50 primeros del orden del sorteo llevan OHLCV, y los 50 son de pump-fun. Los pools tienen entre 30,03 y 31,00 días al pedirlos.
- **Cambio de diseño (aceptado el 5-dic)**: había pensado sortear 50 por launchpad, pero la ventana de meteora-dbc solo tiene 2 pools, así que se
  volvió a la lectura literal del encargo (100 al azar de la ventana de 30 d). **El resultado se etiqueta como de pump-fun (99 de 100)**,
  aquí y en cualquier cifra que se derive de él. Todas las cifras de abajo son de los 99 de pump-fun (o de los 50 con OHLCV, todos de
  pump-fun). El único pool de meteora-dbc (`4p9wjADm…`: reserva $1.689, volumen 24 h $396, sin OHLCV) queda fuera de ellas y solo
  figura en `groups.ALL` y `groups.meteora-dbc` de `naive-summary.json`.
- **Peticiones**: `PM(100 sorteados)` en 2 llamadas (`naive/2026-12-05T19-02-44-894Z_0001`, `naive/2026-12-05T19-02-45-414Z_0002`;
  100 de 100 devueltos); `PM(destinos de los 4 graduados)` (`naive/2026-12-05T19-02-45-651Z_0003`; 4 de 4); `OH` de los 50 pools de curva
  más los destinos de los 3 graduados que hay entre ellos: 53 llamadas, todas 200 (`naive/2026-12-05T19-02-45-940Z_0004` …
  `naive/2026-12-05T19-02-59-850Z_0056`; lista en `naive-fetch.json` → `ohlcv`).

**Reglas** (`naive-summary.json` → `rules`):
- **Vivo por reserva** (la forma obvia): `reserve_in_usd` del pool listado (la curva), por encima de $0, de $100 o de $1.000.
- **Vivo por volumen 24 h**: el `volume_usd.h24` de `PM` (curva + destino) es mayor que 0.
- **Vivo por actividad sostenida** (la regla vigente): `deathOf` con margen 0 sobre el volumen horario del token, que es la curva hasta la
  hora de `completed_at` (inclusive) más el destino desde esa hora (inclusive). Vivo = censurado (todavía no ha muerto). No incluye otros
  pools del token (`/tokens/{mint}/pools`), que sí entrarán en la descarga final.
- **Activo ahora**: alguna hora sostenida (con la misma definición que `deathOf`) en las últimas 48 h observadas, aunque el token haya
  muerto antes según la regla. **Se publica siempre junto a la regla, en la misma tabla y con las reviviscencias** (decisión del 5-dic,
  `CLAUDE.md` § Alcance): la cifra de la regla nunca aparece sin esta columna al lado.

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **pump-fun: por reserva, casi todos parecen vivos**: de los 99, **95 tienen reserva > $0, 91 ≥ $100 y 83 ≥ $1.000**. Los 4 con reserva $0 son justo los 4 graduados, cuya curva queda vacía al migrar. | `naive-summary.json` → `groups.pump-fun.alive_by_reserve`, `rows[].reserve_in_usd`; `PM` arriba. | — |
| [medido] **pump-fun: la reserva de una curva muerta es la de una curva recién creada**: la mediana de las 99 es **$1.502** (p25 $1.251, p75 $1.658). Coincide con los ~$1.600 de una curva recién creada que se midieron el día 1. | `rows[].reserve_in_usd`; spike.md § g y § b. | [inferido] En pump-fun, `reserve_in_usd` mide lo que queda en la curva, no si alguien opera el token. Es la lección de rug-radar sobre la liquidez de la curva, vista ahora desde el otro lado. |
| [medido] **pump-fun: con volumen 24 h > 0, 24 de 99**: 22 por la curva y 2 graduados solo por su destino (`FNuBWqv5…` y `6RNjJPtM…`). 13 de esos 24 suman menos de $10 (de $1,13 a $8,49). | `groups.pump-fun.alive_by_volume_h24_gt0`; `rows[].volume_h24`, `dest_volume_h24`. | — |
| [medido] **pump-fun, por actividad sostenida (la regla vigente): 0 de 50 vivos.** Los 50 están muertos según `deathOf`. Su T (hora de muerte) se reparte así: ≤ 1 h en 14, ≤ 24 h en 29 y ≤ 7 d en 48. El máximo es 221 h. | `groups.pump-fun.ohlcv_subset.alive_by_activity`, `rows[].activity`; `OH(…)` en `naive-fetch.json`. | — |
| [medido] **Matriz reserva frente a la regla** (n = 50, pump-fun): con el umbral de $0, **47 vivos por reserva y muertos por actividad**, 3 muertos por las dos y **0 vivos por actividad**. Con $100: 43 / 7 / 0. Con $1.000: 38 / 12 / 0. | `ohlcv_subset.confusion_reserve_vs_activity`. | — |
| [medido] **Pero 40 de los 50 tienen reviviscencias** (horas sostenidas después de h\* + 48), frente a 1 de 186 en el piloto. **Activos ahora: 11 de 50.** Matriz reserva frente a "activo ahora": con $0, 10 vivos por las dos, **37 vivos por reserva e inactivos**, 1 activo con reserva $0 (`FNuBWqv5…`, graduado; la actividad está en el destino) y 2 muertos por las dos. Con $1.000: 9 / 29 / 2 / 10. | `ohlcv_subset.with_revivals`, `active_now_sustained_last_48h`, `confusion_reserve_vs_active_now`; `rows[].activity.revivals`, `last_sustained_hour`. Comprobado: revivals > 0 ⇔ última hora sostenida > h\* + 48 en los 50. | [inferido] Lo que megafilter conserva a los 30 d está muy enriquecido en tokens que volvieron a tener actividad después de morir. Es una muestra con sesgo de supervivencia, no la cohorte. |
| [inferido] **Lo que concluiría quien hiciera la idea del listing tal cual** (pump-fun): "a los 30 días sigue vivo el ~84–96 % de los tokens" (por reserva: 83 y 95 de 99) o "~24 %" (por volumen 24 h > 0: 24 de 99). **Las dos cifras salen de un denominador equivocado**: son ~216 pools que megafilter conserva de los ~40.000 que se lanzan en un día (filas de arriba), y no las cohortes. Además, la reserva no mide actividad. Por nuestra regla, **ninguno** de los 50 sobrevive sin interrupción, y solo 11 de 50 están activos ahora. | Filas anteriores. | La regla no cambia: T es el primer silencio de 48 h. "Activo ahora" y las reviviscencias se publican en la misma tabla que la regla (decisión del 5-dic). En las cohortes que seguimos hacia delante, las reviviscencias solo se han medido en el piloto (1 de 186). |

**Límites de (b)**: es una sola ventana de 24 h por edad, un solo día de calendario (T0 = 5-dic) y n = 50 con OHLCV, todos de pump-fun.
No se piden los otros pools del token (`/tokens/{mint}/pools`). El margen de estabilidad es 0 (provisional, spike.md § h).

---

## (a) Diseño, sin llamadas: matriz de confusión en la descarga final

**Objetivo**: medir sobre **los mismos tokens que la curva de supervivencia**, y no sobre la cola de megafilter, cuánto se
equivoca la forma obvia ("vivo" = el pool tiene reserva) frente a la regla vigente, por launchpad.

**Qué se guarda por token, en el mismo momento**:
1. **`PM` de su pool de curva**, que ya se pide para la graduación (`launchpad_details`): se guardan `reserve_in_usd`, `volume_usd.h24`
   y `transactions.h24`, con la hora de la respuesta (`t_res`). Si está graduado, también el `PM` del destino (los mismos campos), en
   lotes de 50.
2. **El OHLCV del token** (curva + destino + demás pools) y el estado `deathOf` con la `lastObservedHour` de su propia descarga
   (hora de descarga − margen de estabilidad). Se guardan `status`, `T`, `h*`, `revivals` y la última hora sostenida.
3. **Mismo momento**: el `PM` de un lote se pide justo antes de su OHLCV. Se guardan `t_res` y la hora de cada descarga de OHLCV, y si
   la diferencia supera 1 h, la fila se marca. La matriz se calcula **solo con la reserva tomada en esa misma pasada**, nunca con
   `reserve_in_usd_at_capture` (la del día de la captura).
4. **No cuesta llamadas extra**: `PM` ya está en el plan de graduación (0,02 llamadas/pool) y el destino añade ≤ 0,02.

**Matrices, por launchpad** (pump-fun como muestra al ~3,75 %, con su n; los demás, enteros; nunca sumados como si todo fuera muestra):
- Filas: **vivo por reserva** del pool de curva, con 3 umbrales: > $0, ≥ $100 y ≥ $1.000. Variante: reserva de curva + destino.
- Columnas: **vivo por actividad sostenida** = `deathOf` censurado (no muerto) en el momento de la descarga.
- Además, la misma matriz contra **"activo ahora"** (alguna hora sostenida en las últimas 48 h observadas), y las reviviscencias.
  Se publica siempre al lado de la de la regla (decisión del 5-dic).
- **`no_info`** va aparte (no tiene estado de actividad), con su reserva, y no entra en las matrices.
- En cada celda: n, y la proporción sobre la fila y sobre la columna. También el desglose por edad del token en la descarga
  (≤ 1 d, 1–7 d, 7–14 d y > 14 d), porque la reserva de una curva muerta no cambia con la edad y la actividad sí.

**Salida**: `data/findings/naive.json` (`confusion_sets`; antes se llamaba `naive-confusion.json`) con consulta, parámetros, timestamp y n (regla 2 de `CLAUDE.md`). La web la muestra
junto a (b): "lo que ve megafilter a 30 d" frente a "lo que pasa en la cohorte".

**Requisito de la descarga final**: anotado en `CLAUDE.md` § Alcance.
