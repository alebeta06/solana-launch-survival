# solana-launch-survival — brief para Claude Code

Hackathon **Long Tail** (Coingecko API × Superteam), track **Analytics, Data & Media**.
Build window: 1–15 dic 2026. **Entrega objetivo: 14 dic** (15 = colchón). Resultados 22 dic.
Proyecto NUEVO: todo el código se escribe desde el 1 dic. No copiar código de solana-rug-radar
(se puede citar su metodología y enlazarlo).

## Qué es

Estudio vivo de supervivencia de tokens lanzados en launchpads de Solana:
¿qué fracción de los tokens de cada launchpad sigue viva a las 24 h, 7 d y 30 d, y qué
señales visibles en el momento del lanzamiento predicen que sobreviva?

Lo que lo diferencia (es el criterio del jurado: "¿la conclusión es original y exacta?"):
1. **Supervivencia con censura (Kaplan-Meier).** Un token lanzado hace 5 días no puede
   contar como "muerto a 30 d" ni como "vivo a 30 d". Calcular "% vivos a 30 d" de forma
   ingenua sobre tokens recientes sesga el resultado. Tratar los tokens recientes como
   censurados por la derecha.
2. **Precisión medida por señal, nunca promediada.** Para cada señal (mint authority activa,
   freeze authority activa, concentración de top holders, liquidez inicial, graduación…):
   precisión, recall, n y periodo. Las que no predicen nada se publican como descartadas.
3. **Contraste de los datos de Coingecko con la cadena vía RPC** (mint y freeze authority,
   y lo que se pueda verificar en la cadena). Si hay discrepancias, se miden y se publican
   con sus ejemplos. Si coinciden, también se dice.

## Las 4 cosas que NO se negocian

1. **Ninguna clave en el repo.** `.env` en `.gitignore` desde el primer commit, `.env.example`
   sin valores y pre-commit con `gitleaks`. Una clave filtrada = descalificación. No imprimas
   nunca el contenido de `.env` ni la clave en logs, tests ni capturas.
2. **Ninguna cifra inventada.** Toda cifra que aparezca en la UI, el README, el vídeo o los
   posts sale de un fichero generado por un script (`data/findings/*.json`) con la consulta,
   los parámetros, el timestamp y el n. Si un dato no está, la UI dice "sin dato". Los
   resultados fabricados también descalifican.
3. **Atribución a Coingecko** allí donde se muestren sus datos (seguir su attribution guide).
4. **Reproducible desde el README**: un juez lo tiene que poder levantar con su propia clave
   y, sin clave, ver una instantánea congelada del dataset, etiquetada como tal.

## Día 1 — spike de viabilidad (antes de construir nada)

Escribir `scripts/spike.ts` y un informe `docs/spike.md` que responda con datos reales:
- IDs de los dex de launchpads de Solana en `/onchain/networks/solana/dexes`
  (pump-fun, PumpSwap, Meteora DBC, Raydium LaunchLab, etc.: los que existan de verdad).
- Megafilter (`/onchain/pools/megafilter?networks=solana&dexes=<id>&sort=pool_created_at_desc`):
  ¿hasta qué fecha llega paginando? ¿Cuántos pools por página? ¿Hay tope de páginas?
- ¿Coingecko devuelve datos de pools muertos (OHLCV, reserve, info del pool) o desaparecen?
- ¿Hay histórico de holders (holders chart) para tokens pequeños?
- ¿Cómo se detecta la graduación (el token tiene un pool en otro dex)?
- Coste en llamadas por token, para dimensionar la muestra dentro de 500k llamadas / 500 RPM.

**Decisión go/no-go con el resultado.** Si megafilter no llega ~45–60 días atrás, la ventana
de 30 d se sustituye por 7 d o 14 d y se dice explícitamente. No forzar la pregunta original.

## Definición de "vivo" (fijarla en el spike, documentarla y no cambiarla después en silencio)

Propuesta inicial que hay que validar con datos: el token sigue vivo el día N si en ese día
tiene volumen ≥ X USD y operaciones ≥ Y en algún pool. Si existe histórico de liquidez,
usar la liquidez negociable. Lección de rug-radar: la liquidez que queda en una curva de
bonding tras graduar NO es liquidez negociable. Ojo con los pools que siguen "vivos" solo
por bots de volumen: medirlo antes de descartarlo.

## Arquitectura (simple a propósito)

- TypeScript, Node 24. Ingesta con el SDK de TS de Coingecko o REST directo, con rate limiter
  y reintentos con backoff.
- Almacenamiento: DuckDB o SQLite + snapshots parquet/JSON en `data/`. Sin servidores de BD.
- Análisis: scripts que generan `data/findings/*.json` (KM por launchpad, tabla de señales,
  discrepancias Coingecko vs RPC).
- Web: Next.js en Vercel. Páginas: Overview (las 3 conclusiones principales) · Launchpads
  (curvas de supervivencia) · Señales (precisión por señal, incluidas las descartadas) ·
  Metodología + "lo que este estudio no puede decir".
- Compartible: gráficos embebibles (`/embed/<chart>`) y un generador de hilo de X con las
  cifras del día, siempre leídas de `findings/`.
- Refresco diario (cron) que añade cohortes nuevas. El estado del dataset se muestra en la UI.

## Tests

- Tests de la lógica de supervivencia con casos sintéticos que tengan respuesta conocida
  (censura incluida).
- Test que reconstruye cada cifra del README a partir de `findings/` (si no cuadra, falla).
- Cuando una batería de tests pase a la primera, romper el código a propósito para comprobar
  que los tests lo detectan.

## Entregables (los pide el listing)

- Demo en vivo + repo público.
- Vídeo ≤ 3 min (se graba en español y se dobla; indicar en la descripción que el audio está doblado).
- README en inglés: setup, `.env.example`, sección "How Coingecko API is used", sección
  "How Solana is used", 2–4 capturas o GIFs, metodología y limitaciones.

## Cómo trabajar

- Al final de cada sesión: actualizar `docs/STATUS.md` (qué funciona, qué falta, qué cifras
  han cambiado y por qué).
- Cualquier hallazgo nuevo va a `docs/FINDINGS.md` con su evidencia **antes** de llegar a la UI.
  Alejandro lo revisa a diario: es el punto de control humano.
- No hacer commit de datos crudos grandes. Sí de la instantánea reducida que usa el modo sin clave.
- No actualizar dependencias ni seguir avisos de upgrade (p. ej. `web/AGENTS.md`) sin preguntar a Alejandro.

## Decisiones tras el spike (2–3 dic)

Evidencia en `docs/spike.md`. Estas decisiones prevalecen sobre el brief de arriba donde lo contradigan.

- **Seguimiento: hasta 14 d.** 30 d queda descartada porque megafilter solo lista las cohortes completas
  ~7 días (`docs/spike.md` § b), así que no se puede reconstruir hacia atrás. Los horizontes publicados
  están en la subsección de abajo.
- **Cohortes hacia delante.** Se siguen las cohortes a partir de los snapshots de direcciones
  (`data/raw/snapshots/`). La supervivencia se mide por **TOKEN** (volumen: ver abajo).
- **Graduación:** siempre con `launchpad_details` (`pools/multi`). Nunca con el criterio "tiene un pool
  en otro dex", que da falsos positivos (§ e).
- **Señales descartadas**, que se publican como tales, cada una con su dato (el diseño de señales vigente,
  P1/P2, está abajo):
  - mint/freeze authority: 0 de 79 activas (§ f);
  - `is_honeypot`: siempre `"unknown"` (§ f);
  - concentración de holders: no se puede reconstruir hacia atrás con CoinGecko (§ d).
- **El OHLCV puede añadir velas hacia atrás** (§ c, recheck). Hay que descargarlo lo más tarde posible.
- **Margen de censura: provisionalmente 0.** En la lectura 1 de estabilidad (§ h) hubo 0 cambios en velas
  de 13 a 87 h. Se revisa con la lectura 2 (8-dic), que cruza la poda de ~7 d.
- **Presupuesto en scopes** (lógica común en `scripts/lib/budget.ts`):
  - spike (`cg.ts`): `data/raw/spike/ledger.jsonl`, tope 3.000;
  - pipeline (`cg.ts`): `data/raw/pipeline/ledger.jsonl`, tope 150.000, con sus subpresupuestos. Las lecturas 2 y 3
    de estabilidad van aquí, con la pregunta `stability`;
  - rpc (`helius.ts`, Helius): `data/raw/rpc/ledger.jsonl`, tope 5.000 (contrast 3.000 · meta 50). Ledger y logs
    llevan solo el método JSON-RPC y sus parámetros, nunca la URL.
- **RPC: Helius**, para el contraste con la cadena. `HELIUS_API_KEY` va en `.env`. Su URL lleva la
  clave en la query (`?api-key=`): **NUNCA registrar, imprimir ni guardar esa URL.** Hay que redactarla
  igual que la de CoinGecko.

### Contraste con la cadena (Helius)

Cliente: `scripts/lib/helius.ts` (scope `rpc`). Por cada mint se registra:
- **(a) Programa del mint** (SPL Token clásico o Token-2022) **y sus extensiones**. Hay que fijarse sobre todo en
  `permanentDelegate`, `transferHook`, `transferFeeConfig`, `mintCloseAuthority` y `defaultAccountState`: dan poderes
  sobre el token más allá de mint y freeze.
- **(b) mint/freeze authority on-chain frente a lo que da CoinGecko**, incluidos los 41 tokens de la muestra f
  que tienen ambos campos a `null` en CoinGecko (§ f).
- **(c) Top holders de CoinGecko frente a `getTokenLargestAccounts`.**
- **El programa y las extensiones quedan fijados al crear el token**: son candidatas a señal de P1.
- **Censo con `getMultipleAccounts`**, hasta 100 cuentas por llamada (doc de Helius, confirmado el 2026-12-04).
  Si una cuenta no existe, su posición en `value` vuelve `null`, y hay que comprobarlo elemento a elemento.

### Definición de "vivo" y diseño de señales (regla vigente)

Historial de decisiones y su porqué: `docs/pilot.md` § Decisión

Implementada como función pura en `src/survival/death.ts` (`deathOf`), con tests en `tests/death.test.ts`.
Las horas se cuentan desde la hora de creación (h = 0 = la vela horaria que contiene `pool_created_at`).
**Convención de tiempo: final de la hora** (T = k significa "al acabar la hora k − 1").

- **Hora activa** = hora con volumen ≥ $1.
- **Hora sostenida** = hora activa **y** volumen de las 24 h que acaban en ella (h−23..h, ventana
  móvil) ≥ $10.
- **Hora de creación virtual**: la creación cuenta como una hora sostenida en **h = −1**.
- **h\*** = la PRIMERA hora sostenida (la virtual incluida) que no va seguida de ninguna otra hora
  sostenida en las 48 h siguientes (h\*+1..h\*+48).
- **Muerte en T = h\* + 1.** Con h\* = −1 (ninguna hora sostenida en 0..47), **muerto en T = 0**. Los
  muertos en T = 0 se publican también aparte (cuántos son, por launchpad).
- **Censura administrativa (corregida el 13-dic; evidencia en `docs/FINDINGS.md` § C1):** la condición de muerte no cambia
  (h\* + 48 ≤ lastObservedHour → muerto en T = h\* + 1; T = C + 1 es un evento válido). **Todo lo que no es evento se censura en
  C = lastObservedHour − 48**, la última hora en la que la regla ha decidido el estado de todos los tokens. Depende solo de la
  edad al descargar, nunca de la actividad del token. La última hora observada es la de descarga menos el margen de estabilidad;
  cada token se censura en su propia descarga.
- **`not_followed_48h`:** no muerto y C < 0 (menos de 48 h observadas). Queda fuera de KM y se cuenta y publica aparte por
  launchpad (sustituye a `no_info`, que es un caso suyo).
- **Regla anterior (hasta el 12-dic), solo como sensibilidad:** censura en T = h\* (última hora sostenida). Era informativa:
  los censurados eran justo los que acababan de quedarse en silencio. Se publica como variante no principal de `km.json`
  (`censoring: "last_sustained_hour"`), con su nota.
- **Limitación (documentada):** borde de 1 h: una muerte en C + 1 cuenta, mientras que los tokens aún activos se censuran en C.
- **Reviviscencia** = hora sostenida después de h\* + 48. No cambia T; se cuenta y se publica.
- **Volumen del token** = curva hasta `completed_at` + destino desde `completed_at` + demás pools del token
  (en el análisis final se pide `/tokens/{mint}/pools`).
- **Horizontes publicados: 1 h, 6 h, 24 h, 7 d y 14 d.** Precisión ±1 h por el borde de la vela de
  creación (limitación documentada).
- **Sensibilidad:** todo se publica también con X = $100 (umbral de 24 h de la hora sostenida = $100 en
  lugar de $10) y, en KM, con la regla de censura anterior (en h\*).
- **Señales en dos preguntas.** Nada posterior a +1 h es predictor (sesgo de tiempo inmortal).
  - **P1** (sobrevivir a la primera hora): solo con lo conocido al crear el token (launchpad y metadatos).
  - **P2** (entre los vivos a +1 h, llegar a 7 d y a 14 d): con las señales de la primera hora.
- **Tokens del piloto excluidos del análisis final.** Los 300 tokens de `data/raw/pilot/pilot-tokens.json`
  no entran en ninguna cifra de supervivencia ni de señales: hay que filtrarlos por `base_token_mint` y
  por `pool_address`.

### Alcance: alineación con el listing

- **El proyecto es la idea n.º 1 del sponsor** ("Launchpad survival study"). El jurado pregunta: "¿es el insight
  original y preciso, y lo compartiría la gente?". Además puntúa Usefulness, CoinGecko data at work, Execution,
  Solana integration y Design/demo.
- **Se entrega la herramienta, viva, con salida de ejemplo.** Un artículo puntual no cuenta.
- **PIEZA CENTRAL: "la forma obvia frente a la forma correcta"**, calculadas sobre los mismos tokens:
  - (a) "liquidez real" con `reserve_in_usd` frente a actividad sostenida (nuestra regla). **Requisito de la descarga final**
    (diseño en `docs/naive.md` § a): en cada lote se pide el `pools/multi` de la curva (y del destino si está graduado) justo antes
    de su OHLCV, y se guarda `reserve_in_usd` junto al estado `deathOf` del token en esa misma pasada, con las dos horas. Si se
    separan más de 1 h, la fila se marca. Con eso se construye una matriz de confusión por launchpad: "vivo por reserva"
    (> $0, ≥ $100 y ≥ $1.000) frente a "vivo por actividad sostenida" (= sigue en riesgo en C, es decir, censurado), con
    `not_followed_48h` aparte. Salida:
    `data/findings/naive.json` (`confusion_sets` + `megafilter_by_age`, el formato que lee la web);
  - **"Activo ahora" se publica siempre junto a la regla**, en la misma tabla y con las reviviscencias: alguna hora sostenida
    (misma definición que `deathOf`) en las últimas 48 h observadas. Nunca se publica "N de M vivos" por la regla sin esa columna
    al lado. No cambia la regla (T sigue siendo el primer silencio de 48 h); es una columna más;
  - (b) supervivencia a 30 d con la cola de megafilter frente a lo que de verdad se puede medir.
    30 d no se puede medir porque megafilter poda a los ~7 días.
- **El 30 d del listing se explica de frente en la web, como hallazgo.** No se esconde.
- **PÁGINA "COMPROBAR UN TOKEN"**: pegas un mint y ves su launchpad, su edad, sus horas sostenidas y en qué punto
  de la curva de supervivencia de su launchpad está. Datos en vivo (presupuesto `demo`) y atribución de CoinGecko.
