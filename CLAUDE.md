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

## Decisiones tras el spike (2–3 dic)

Evidencia en `docs/spike.md`. Estas decisiones prevalecen sobre el brief de arriba donde lo contradigan.

- **Ventanas: 24 h, 7 d y 14 d.** 30 d queda descartada porque megafilter solo lista las cohortes
  completas ~7 días (`docs/spike.md` § b), así que no se puede reconstruir hacia atrás.
- **Cohortes hacia delante.** Se siguen las cohortes a partir de los snapshots de direcciones
  (`data/raw/snapshots/`). La supervivencia se mide por **TOKEN**, agregando la curva, el pool de
  destino y cualquier otro pool del token.
- **Graduación:** siempre con `launchpad_details` (`pools/multi`). Nunca con el criterio "tiene un pool
  en otro dex", que da falsos positivos (§ e).
- **Señales = "señales de la primera hora"**, con análisis por landmark a +1 h desde la creación.
  Nada que ocurra después del landmark puede ser predictor (sesgo de tiempo inmortal). Se publican
  como **descartadas**, cada una con su dato:
  - mint/freeze authority: 0 de 79 activas (§ f);
  - `is_honeypot`: siempre `"unknown"` (§ f);
  - concentración de holders: no se puede reconstruir hacia atrás con CoinGecko (§ d).
- **El OHLCV puede añadir velas hacia atrás** (§ c, recheck). Hay que descargarlo lo más tarde posible
  y censurar con margen. El margen se fijará con la prueba de estabilidad (§ h).
- **RPC: Helius**, para el contraste con la cadena. `HELIUS_API_KEY` va en `.env`. Su URL lleva la
  clave en la query (`?api-key=`): **NUNCA registrar, imprimir ni guardar esa URL.** Hay que redactarla
  igual que la de CoinGecko.
- **Tokens del piloto excluidos del análisis final.** Los 300 tokens de `data/raw/pilot/pilot-tokens.json`
  (con ellos se eligen los umbrales de "vivo") no entran en ninguna cifra de supervivencia ni de señales:
  hay que filtrarlos por `base_token_mint` y por `pool_address`.

### Definición de "vivo" y diseño de señales (3 dic, tras el piloto)

Decididas por Alejandro a partir de `docs/pilot.md` (§ Decisión). Donde contradigan una línea anterior de
esta sección (p. ej., las ventanas o el landmark de las señales), prevalecen estas.

- **Hora activa** = hora con volumen ≥ $1.
- **Regla de muerte** (corrige la del 3 dic, "muere en la hora siguiente a su última hora activa si
  después hay ≥ 48 h con < $10 en cada 24 h", que era ambigua). Implementada como función pura en
  `src/survival/death.ts`, con tests en `tests/death.test.ts`:
  - **Hora SOSTENIDA** = volumen ≥ $1 **y** volumen de las 24 h que acaban en ella (h−23..h, ventana
    móvil) ≥ $10.
  - **h\*** = la PRIMERA hora sostenida que no va seguida de ninguna otra hora sostenida en las 48 h
    siguientes. **MUERTE en T = h\* + 1** (horas desde la creación).
  - Si las 48 h posteriores a h\* no se han observado enteras (fecha de descarga − margen de estabilidad),
    el token está **CENSURADO** en la última hora observada.
  - **Hora de creación VIRTUAL** (ajuste del 3 dic; sustituye a la versión de hoy "sin ninguna hora
    sostenida → muerto en t = 0"). La creación cuenta como una hora sostenida virtual en h = −1, con la
    misma regla:
    - si no hay ninguna hora sostenida en 0..47 y esas 48 h se han observado → **MUERTO en T = 0**;
    - si no hay ninguna y se han observado menos de 48 h → **CENSURADO**;
    - si la primera hora sostenida es ≥ 48 → **MUERTO en T = 0**, y esa actividad cuenta como
      reviviscencia.

    Los muertos en T = 0 se publican también aparte (cuántos son, por launchpad).
  - **Convención de tiempo: final de la hora** (ajuste del 3 dic). Muertos: T = h\* + 1. Censurados:
    **T = lastObservedHour + 1**.
  - Una hora sostenida después de h\* + 48 es una **REVIVISCENCIA**: no cambia T, se cuenta y se publica.
- **Volumen del token** = curva hasta `completed_at` + destino desde `completed_at` + demás pools del token
  (en el análisis final **sí** se pide `/tokens/{mint}/pools`).
- **Horizontes publicados: 1 h, 6 h, 24 h, 7 d y 14 d.** Precisión ±1 h por el borde de la vela de
  creación (limitación documentada).
- **Sensibilidad:** todo se publica también con X = $100.
- **Señales en dos preguntas.** Nada posterior a +1 h es predictor.
  - **P1** (sobrevivir a la primera hora): solo con lo conocido al crear el token (launchpad y metadatos).
  - **P2** (entre los vivos a +1 h, llegar a 7 d y a 14 d): con las señales de la primera hora.
