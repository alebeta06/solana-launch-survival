# Plan: página "Check a token" (`/check` + `/api/check`) — para revisar

Plan sin código ni llamadas (6-dic). Etiquetas: [medido] (sale de un fichero) / [inferido] / **decisión** (la toma Alejandro).
Punto de partida (ya en el repo): `web/app/api/check/route.ts` valida el mint (`web/lib/mint.ts`) y responde 501; la clave se lee
solo en `web/lib/server/coingecko.ts` (`server-only`); `web/tests/bundle.test.ts` ya comprueba que una clave centinela no llega al
bundle del cliente. Next tiene `turbopack.root` en la raíz del repo, así que la web puede importar `src/` y `scripts/pipeline/lib/`.

## Decisiones (Alejandro, 6-dic) — prevalecen sobre el resto del documento

1. **(b) Upstash Redis.** Implementado contra una interfaz pequeña (`incr` con TTL, `get`, `set` con TTL; `web/lib/server/store.ts`).
   La implementación de producción usa la **API REST de Upstash con `fetch`, sin dependencias nuevas**: `/multi-exec`,
   `SET … EX NX` + `INCR` para las ventanas. El fake en memoria está solo en `web/tests/memory-store.ts`. Sin las variables de
   Upstash, `/api/check` responde **503 "disabled"** (fail-closed) y nunca cae a memoria.
2. **Tope global de 30 llamadas/min** a CoinGecko desde la web, **presupuesto `demo` de 4.000** (contador global en Redis, sin caducidad)
   y **`CHECK_ENABLED`**: solo vale `1`; por defecto, apagado → 503.
   **La web se despliega en Vercel DESPUÉS del lote 2 (12–13 dic).**
3. **Límite por IP: 10 consultas / 10 min** (primera entrada de `x-forwarded-for`, que pone Vercel). Cuentan también las consultas
   que salen de la caché.
4. **Más de 1.000 h: sin estado**, solo "activo ahora". También queda sin estado si alguna página de OHLCV viene llena (1.000 velas),
   porque entonces puede haber historia anterior sin leer.
5. **Pools sin leer → sin estado, con el motivo**: más de 6 pools con OHLCV (no se pide ninguno), o la página de pools llena (20).
6. **404 y lista vacía** se tratan igual: "no pools for this mint".

## 1. Flujo por consulta

| Paso | Qué | Llamada | Lógica reutilizada (sin copiar) |
|---|---|---|---|
| 0 | Validar el mint (base58, 32–44) → caché (5 min) → límites (§ 3). Si algo falla aquí, **0 llamadas**. | — | `web/lib/mint.ts` |
| 1 | Pools del token: `tokens/{mint}/pools?include_inactive_source=true`, **solo la página 1** (20 pools). | 1 | `parsePoolList` (`cg-parse.ts`) |
| 2 | Curva = el pool cuyo `dex` es uno de los 6 launchpads y cuyo base es el mint. Si no hay → caso límite (§ 2). | — | `LAUNCHPADS` |
| 3 | `pools/multi/{curva,destino?}`: `launchpad_details` (graduación, `completed_at`, destino) **y la reserva actual** de curva y destino, en la misma pasada, justo antes del OHLCV (como el pipeline). Graduación siempre con `launchpad_details` (CLAUDE.md). | 1 | `parsePoolList`, `parseLaunchpadDetails` |
| 4 | Pools extra (el token como base, ni curva ni destino). | — | `extraPools` (`cg-parse.ts`) |
| 5 | OHLCV `hour`, `limit=1000`, **1 página por pool**: curva, destino (si lo hay) y extras. | 1 por pool | `parseOhlcv` |
| 6 | Serie + regla: `buildSeries` (margen 0, `fetchedAt` = primera `t_request` del OHLCV), `deathOf`, `sustainedHours`, `activeNow`. | — | `scripts/pipeline/lib/series.ts`, `src/survival/death.ts` (las mismas funciones; un test lo comprueba comparando con `tokens.jsonl` de run/test) |
| 7 | Posición en la curva KM de su launchpad, de `data/findings/km.json` (variante principal, X = $10), con el cargador de la web (`loadFinding`, valida con el esquema). | — | `web/lib/findings.ts` |
| 8 | Respuesta JSON con atribución de CoinGecko (§ 5) y el `t_request` de cada dato. | — | — |

El **fetch** (paso 1, 3 y 5) se escribe en la web: es transporte (cabecera, timeout, presupuesto), no lógica del estudio. `run-lote.ts`
no sirve tal cual: importa `node:crypto`, checkpoints y ledger de disco, y su `fetchOhlcv` devuelve un resumen, no las velas.

### Llamadas por consulta

[medido] En run/test (300 tokens, 50 por launchpad, `data/raw/pipeline/run/test/{pools,ohlcv,run-rows}.jsonl`): `tokens/{mint}/pools`
cabe en **1 página en los 300**; el **OHLCV cabe en 1 página en los 400 pools** (máx. 145 velas); pools con OHLCV por token:
**1 → 222 · 2 → 58 · 3 → 19 · 5 → 1** (media 1,33).

| Caso | Llamadas | Frecuencia en run/test [medido] |
|---|---|---|
| Típico (no graduado, sin extras): tp + pm + OHLCV curva | **3** | 222 de 300 |
| Graduado (curva + destino) o con 1 extra | **4** | 58 de 300 |
| 3 pools | 5 | 19 de 300 |
| Máximo visto | 7 | 1 de 300 |
| Media | **3,33** | — |
| No es de ningún launchpad / mint sin pools | **1** | — |
| En caché o rechazada por límites | **0** | — |

- **Cap duro por consulta: 8 intentos** (reintentos incluidos): 1 tp + 1 pm + ≤ 6 OHLCV. Se reserva el intento ANTES de enviarlo
  (como el ledger). Si el token necesita más de 6 OHLCV, no se pide ninguno de más y **no se publica el estado** ("too many pools to
  check here"): con volumen sin leer, `deathOf` podría dar muerto a un token vivo. [medido] 0 de 300 llegan a ese tope.
- [inferido] Presupuesto `demo` 4.000 / 3,33 ≈ **1.200 consultas sin caché**.

## 2. Casos límite

| Caso | Qué hace | Llamadas |
|---|---|---|
| Mint con formato inválido | 400, sin llamar | 0 |
| Mint inexistente o desconocido para CoinGecko (404 o lista vacía; **no medido**, se trata igual) | "Not found on CoinGecko (Solana)" | 1 |
| Token que no es de los 6 launchpads (ningún pool con `dex` de la lista) | "Not launched on one of the 6 launchpads studied"; muestra los dex de sus pools; sin OHLCV | 1 |
| Token de más de 1.000 h (la página de 1.000 velas no llega a la hora de creación) | **No se calcula el estado**: la regla necesita la serie completa desde h = 0. Se muestran launchpad, edad, reserva y "activo ahora" (las últimas 48 h sí caben). Posición: "beyond the published horizons (14 d)". Sin paginar hacia atrás. | 3–8 |
| Token de 336–1.000 h | Estado calculado; posición "beyond the last published horizon (14 d)" | 3–8 |
| Pool sin velas (lista vacía) | Volumen 0 en ese pool, y se dice en la respuesta ("no candles for pool …"). [medido] El OHLCV no indexa tarde (spike.md § h), así que una lista vacía es "sin operaciones". | sin cambio |
| Más de 20 pools (página 1 llena) | No se publica el estado ("more pools than one page"); el resto se muestra. [medido] 0 de 300. | 1–2 |
| API con 429 | **Sin reintento.** 503 "CoinGecko is busy, try again in a minute", con `Retry-After`. Con Redis (§ 3) se activa un enfriamiento global de 60 s, para que otras instancias tampoco llamen. | lo gastado |
| API con 5xx o timeout (10 s) | 1 reintento dentro del cap; si vuelve a fallar, 503. | +1 |
| API con 401/403 | 503 "check unavailable"; log solo del código de estado. | 1 |
| Sin clave (modo snapshot) | "Live check needs an API key"; si el mint está en la instantánea congelada, se muestra de ella, etiquetado como tal. | 0 |
| Sin `km.json` todavía (o inválido) | Todo lo demás se muestra; la posición dice "no data" (nunca una curva inventada). | — |
| Launchpad o horizonte "no data" en `km.json` (< 30 en riesgo) | "no data" en ese punto, igual que en la web. | — |

## 3. Protección de la clave y del presupuesto

Requisitos: caché de 5 min por mint, límite por IP, tope global del scope `demo` (4.000) y, además, **tope global por minuto**. El
último es nuevo y es el que más importa: el pipeline usa 450 RPM de los 500 de la clave. Durante las descargas finales (noches del 10
y del 11), si "check" pasa de ~30 llamadas/min, la clave da 429, y el pipeline **se para tras 3 429 seguidos** (`MAX_CONSECUTIVE_429`).
Propuesta: tope de 30 llamadas/min a CoinGecko desde la web (450 + 30 < 500).

### (a) Todo en memoria, por instancia

- Sin dependencias. Caché, ventana por IP y contadores en un `Map` del módulo.
- En Vercel cada instancia tiene los suyos; una instancia nueva o reciclada empieza de cero. El tope real es **k × tope**, con k = nº
  de instancias, que Vercel decide y que sube justo con la carga.
- **10.000 peticiones**: desde una IP, el límite por IP corta en cada instancia, pero cada instancia nueva le deja pasar otras tantas;
  desde muchas IP no corta nada. El gasto queda acotado por k × tope por instancia, que no se conoce. Con k alto se gastan las 4.000
  de `demo` y se pasa de 30/min: **riesgo real de parar la descarga final con 429**. Además, el contador de `demo` no queda en ningún
  sitio leíble, así que no se puede saber cuánto se gastó.
- Mitigación sin dependencia: interruptor `CHECK_ENABLED` (variable de entorno) para apagar "check" durante las descargas. Exige
  acordarse y redesplegar.

### (b) Upstash Redis (Marketplace de Vercel) — **dependencia nueva, necesita tu aprobación**

- Contadores atómicos compartidos por todas las instancias:
  - presupuesto `demo`: `INCR` antes de cada intento; si pasa de 4.000, no se envía (igual que el ledger);
  - tope por minuto: 30 llamadas a CoinGecko;
  - límite por IP: p. ej. 10 consultas / 10 min, con la IP de `x-forwarded-for` que pone Vercel;
  - caché por mint con TTL de 5 min, compartida;
  - enfriamiento global de 60 s tras un 429.
- Si Redis no responde → **se falla cerrado** (503, sin llamar a CoinGecko).
- **10.000 peticiones**: las de la misma IP se cortan tras 10; las de muchas IP, a 30 llamadas/min y como mucho 4.000 en total. El peor
  gasto es exactamente el tope, y la descarga final queda protegida. Cada petición cuesta ~3–5 comandos de Redis (~30.000–50.000 en
  total): hay que mirar el límite del plan gratuito en el Marketplace (no lo he comprobado).
- Coste: una dependencia (`@upstash/redis` o `@upstash/ratelimit`), una integración en Vercel y dos variables de entorno, que se
  tratan como la clave: solo servidor y nunca en logs.
- El gasto de `demo` vive en Redis, no en `data/raw/pipeline/ledger.jsonl`. STATUS lo leerá de allí (un script de solo lectura).

### Recomendación: **(b)**

Es la única que da un tope real, y el riesgo no es solo gastar las 4.000 de `demo`. Es que un pico de tráfico en la noche de la
descarga final pare el lote con 429, y ese lote no se puede repetir: megafilter poda a los ~7 días. Con (a), ese riesgo depende de
cuántas instancias levante Vercel, que no controlamos. Si no apruebas la dependencia, haría (a) **con** `CHECK_ENABLED` apagado durante
las dos descargas y un tope bajo por instancia (p. ej. 200 llamadas), y lo diría en la metodología: "approximate per-instance limits".

## 4. La clave

- Solo en `web/lib/server/coingecko.ts` (`server-only`), solo en la cabecera `x-cg-pro-api-key`, nunca en la URL.
- Nunca en la respuesta ni en los logs:
  - los errores de CoinGecko se reducen a `status` + mensaje genérico;
  - el cuerpo del error no se reenvía, porque podría repetir la cabecera;
  - en los logs se escribe solo `METHOD path` y el código de estado.
- Tests con una clave centinela (`FAKE-check-key-…`) y un `fetch` simulado:
  1. ninguna respuesta de `/api/check` contiene la clave en ningún caso: ok, 404, 429, 5xx, 401, timeout, y un upstream que la repite en su cuerpo de error;
  2. `console.*` espiado: ninguna línea la contiene;
  3. la clave va en la cabecera y no en la URL;
  4. el test de bundle que ya existe sigue pasando.
- Lo mismo para las variables de Redis si se aprueba (b).
- Mutación: añadir la URL con la clave a un log o a la respuesta, y el test tiene que fallar.

## 5. Qué muestra la página (en inglés)

- **Token:** launchpad, edad (h), `pool_created_at`, graduado o no y cuándo.
- **Status by the study's rule:** alive / dead / censored / no information.
  - Con T y h\*: "died at hour T, last sustained hour h\*". Si está censurado: "alive for at least T h".
  - Si no se puede calcular (más de 1.000 h, demasiados pools), se dice por qué.
- **Sustained hours:** cuántas son, la primera y la última, y una tira horaria pequeña marcando las horas activas y las sostenidas.
- **Active now:** alguna hora sostenida en las últimas 48 h observadas. Va siempre junto al estado por la regla, igual que en la web.
  También las reviviscencias, si las hay.
- **"Obvious vs correct" para este token:**
  - reserva actual (curva + destino, de `pools/multi`) frente a "alive by sustained activity";
  - se marca con los tres umbrales del estudio (> $0, ≥ $100, ≥ $1.000);
  - una frase: p. ej. "Reserve says alive (≥ $1,000), activity says dead since hour T".
  - Si la curva está graduada, su reserva no es liquidez negociable (lección de rug-radar).
- **Position on the curve** de `km.json`, para su launchpad:
  - "Of the tokens launched on X, S % were still alive at this age (hour a)";
  - si murió: "S % lived longer than this token";
  - con el IC y el n en riesgo; "no data" donde lo diga el fichero;
  - "beyond the published horizons" a partir de 14 d.
- **Atribución:** "Data: CoinGecko API (GeckoTerminal on-chain data)", con enlace, siguiendo su guía de atribución, junto a cada dato
  de CoinGecko. Además, la hora de la consulta y "cached, fetched at …" si viene de caché.
- **Límites a la vista:** la regla mide cuándo para el trading, no por qué. El volumen de bots cuenta como actividad.

## 6. Tests previstos (cuando haya código)

- Mismas funciones que el pipeline: para unos cuantos tokens de run/test, con sus velas guardadas, el flujo de la web da el mismo
  `status`, T y `active_now` que `tokens.jsonl`.
- Contadores de llamadas por caso (§ 1), con `fetch` simulado: 3 / 4 / 1 / 0, cap de 8 intentos y el tope de 6 OHLCV.
- Casos límite de § 2, uno por test.
- Clave (§ 4) y límites (§ 3): caché, IP, tope por minuto y tope total; con (b), contra un Redis simulado.
- Mutaciones, como siempre.

## Decisiones pendientes

1. **(a) o (b)** (§ 3). Si es (b), apruebas la dependencia y la integración de Upstash.
2. **Tope por minuto de 30** llamadas a CoinGecko desde la web, y si "check" se apaga igualmente durante las descargas.
3. **Límite por IP** (10 consultas / 10 min).
4. **Tokens de más de 1.000 h sin estado** (solo "activo ahora"), en lugar de paginar hacia atrás.
5. **No publicar el estado** si hay pools sin leer (más de 6 con OHLCV o más de 20 pools).
