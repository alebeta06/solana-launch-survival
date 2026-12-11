# Runbook de las noches de descarga (10 y 11 de diciembre)

Para Alejandro. Todos los comandos se lanzan **desde WSL, en la raíz del repo**. Los que gastan llamadas están marcados con 💸.
Los scripts no imprimen nunca la clave. El log se revisa al final con un grep (`secrets_check` en el `.status`).

Scripts:
- `scripts/night/run-lote.sh <lote> [args de run.ts]`:
  1. hace un dry-run con `--check-budget` (0 llamadas) y aborta si las llamadas pendientes no caben en lo que queda;
  2. lanza el supervisor con `setsid` + `nohup` y devuelve la terminal;
  3. el supervisor actúa según el código de salida de `run.ts` (tabla de abajo): con 3 (429) y con 5 (5xx) espera 10 min y reanuda
     (como máximo 3 y 6 reintentos, con contadores separados); con 1 y con 2 para;
  4. escribe `logs/night-<lote>-<ts>.log` y `logs/night-<lote>-<ts>.status`.
- Códigos de salida de `run.ts`:

  | Código | Qué pasó | Qué hace el supervisor |
  |---|---|---|
  | 0 | terminado | fin |
  | 1 | error de verdad (un bug, 401/403, Ctrl+C) | para, sin reintentar |
  | 2 | tope de presupuesto | para, sin reintentar |
  | 3 | más de 3 respuestas 429 seguidas | espera 10 min y reanuda, hasta 3 veces |
  | 5 | **nuevo (11-dic).** Una petición falló en sus 5 intentos por un error transitorio: 5xx, 408 o error de red/timeout (status 0 en el ledger). `cg.ts` espera ~2 s, 15 s, 60 s y 120 s (±20 %) entre uno y otro: ~3 min | espera 10 min y reanuda, hasta 6 veces |

  Un 5xx, un 408 o un corte de red sueltos ya no paran el lote: se reintentan dentro de `cg.ts`. El 429 sigue con su mecanismo (código 3).
  Cada intento es una línea del ledger y cuenta en el presupuesto.
- **Candado huérfano.** Si `data/raw/pipeline/.lock` es de un pid muerto (el proceso murió sin cerrar), `run.ts` lo libera solo y escribe
  `stale lock from pid X released` en el log. Si el pid está vivo, sigue fallando: hay otro `run.ts` corriendo, no lo borres.
- `scripts/night/morning-check.sh <lote>` (0 llamadas): lee el último `.status`, hace un dry-run (debe dar 0 pendientes) y resume el
  ledger. Termina con **RESULT: OK** o **RESULT: FALLO**, con los motivos.

## Antes de cada noche: Windows

Los comandos de `powercfg` los escribo de memoria: comprueba el resultado con `powercfg /query` o en la configuración.

- [ ] **Cargador conectado** toda la noche.
- [ ] **Sin suspensión ni hibernación con el cargador** (PowerShell como administrador):
  ```
  powercfg /change standby-timeout-ac 0
  powercfg /change hibernate-timeout-ac 0
  ```
- [ ] **Cerrar la tapa: "No hacer nada" con el cargador.** En el Panel de control → Opciones de energía → "Elegir el comportamiento
  del cierre de la tapa". O desde la línea de comandos:
  ```
  powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
  powercfg /setactive SCHEME_CURRENT
  ```
- [ ] **Windows Update en pausa: OBLIGATORIO.** Configuración → Windows Update → "Pausar actualizaciones" (1 semana). Las "Horas activas"
  no bastan: la noche del 10 al 11 Windows se actualizó, mató la descarga del lote 1 y dejó el candado huérfano. Comprueba que la
  pantalla dice "Actualizaciones en pausa hasta …".
- [ ] **Lanzar SIEMPRE desde Windows Terminal (pestaña de WSL). Nunca desde la terminal de Antigravity:** Antigravity se actualiza y se
  cierra solo, y con él se cierra la sesión de WSL que cuelga de él.
- [ ] **No cerrar WSL:** nada de `wsl --shutdown`. [medido 9-dic] Con todas las ventanas de WSL cerradas, un proceso lanzado con
  `setsid` + `nohup` no sobrevive. **Regla: Windows Terminal abierta toda la noche, minimizada.** Si se cierra, vuelve a lanzar
  `scripts/night/run-lote.sh` con los mismos argumentos: se reanuda desde los checkpoints.
- [ ] Copia de `data/raw` hecha (fuera del repo, como siempre).
- [ ] `git status` limpio.

## A los 2 minutos de lanzar: ¿avanza?

Obligatorio después de cada `run-lote.sh`. Espera 2 minutos (0 llamadas):
```bash
tail -5 logs/night-<lote>-*.log                       # debe haber líneas GET y al menos un "[progress …]" (sale cada 60 s)
wc -l data/raw/pipeline/ledger.jsonl; sleep 30; wc -l data/raw/pipeline/ledger.jsonl   # debe crecer (~200 líneas en 30 s)
ps -ef | grep "run.ts --lote" | grep -v grep          # un solo proceso
```
Si el log acaba en `run.ts exit …` o el ledger no crece, no te vayas a dormir: mira el final del log con la tabla de códigos.

## Noche del 10: lote 1 (cohorte 12-02, 28.470 tokens)

Hoy (8-dic), el dry-run da 76.869 llamadas en el escenario alto y 73.385 con la `o` medida. A 420 RPM son unas 3 h. Quedan
227.777 llamadas del tope de 230.000.

```bash
# 0 llamadas: dry-run de comprobación (el script lo repite antes de empezar)
node --import tsx scripts/pipeline/run.ts --lote 1 --cohort 12-02 --dry-run --check-budget

# 💸 la descarga
scripts/night/run-lote.sh 1 --cohort 12-02
tail -f logs/night-1-*.log          # para seguirla; Ctrl-C solo cierra el tail
```

## Día y noche del 11: lectura 3 → captura 4 → censo → lote 2

**Orden.** Las cuatro tareas que gastan llamadas de CoinGecko usan el scope `pipeline`, que tiene un solo lock: van una detrás de otra,
nunca a la vez, y solo después de que el lote 1 haya terminado (`morning-check.sh 1` en OK). La lectura 3 tiene una **hora mínima** y la
captura 4 una **hora límite**, así que primero la lectura 3 y después la captura 4.

**0. Lectura 3 de estabilidad, a partir de las 13:00Z** (las 08:00 en el reloj de WSL, que está en UTC−5).
- Por qué esa hora: el pool más joven de los 40 se creó el 2026-12-02 a las 18:43Z (`data/raw/spike/h/ohlcv-stability-pools.json`).
  Con 8,75 días (`docs/spike.md` § h) se llega a las 12:43Z del 11. A esa hora todos están podados de megafilter y han pasado más de los
  6,7–7,7 días en que apareció la única vela retroactiva conocida.
- Mismos 40 pools y mismos parámetros que el día 0 y las lecturas 1 y 2. Son 40 llamadas, scope `pipeline`, pregunta `stability`.
```bash
# 💸 40 llamadas
node --import tsx scripts/spike/dfh-fetch.ts h pipeline
# 0 llamadas: comparar con el día 0 y con la lectura 2
node --import tsx scripts/spike/h-stability-compare.ts 2026-12-03 2026-12-11
node --import tsx scripts/spike/h-stability-compare.ts 2026-12-09 2026-12-11
```
La lectura 2 se hizo el 9-dic a las 18:50Z (índice `data/raw/pipeline/stability/index-h-2026-12-09T18-50-13-036Z.json`), así que la
segunda comparación es contra `2026-12-09`. El script busca `index-h-<fecha>*` en `data/raw/spike/h/` y `data/raw/pipeline/stability/`, y falla
si no encuentra exactamente uno.

**1. Captura 4, a mediodía** (17:00Z), después de la lectura 3. Tiene que acabar antes de las ~23Z, porque el script aborta si espera más de 1.000 llamadas.
```bash
node --import tsx scripts/pipeline/capture-cohorts.ts plan 2026-12-11 data/raw/snapshots/cohorts-2026-12-02.jsonl,data/raw/snapshots/cohorts-2026-12-04.jsonl,data/raw/snapshots/cohorts-2026-12-07.jsonl
# 💸 si el plan cuadra:
node --import tsx scripts/pipeline/capture-cohorts.ts run 2026-12-11 data/raw/snapshots/cohorts-2026-12-02.jsonl,data/raw/snapshots/cohorts-2026-12-04.jsonl,data/raw/snapshots/cohorts-2026-12-07.jsonl
```

**2. Censo de los mints nuevos** (Helius, scope `rpc`; se salta los mints que ya están en algún censo).
```bash
node --import tsx scripts/rpc/census.ts plan 2026-12-11 data/raw/snapshots/cohorts-2026-12-07.jsonl,data/raw/snapshots/cohorts-2026-12-11.jsonl
# 💸
node --import tsx scripts/rpc/census.ts run 2026-12-11 data/raw/snapshots/cohorts-2026-12-07.jsonl,data/raw/snapshots/cohorts-2026-12-11.jsonl
node --import tsx scripts/rpc/census-analyze.ts      # 0 llamadas: rehace census-union.summary.json
```
`publish.ts` falla si un token de la KM no está en el censo, así que este paso no se puede saltar.

**3. Población del lote 2** (0 llamadas). `run/2/population.jsonl` ahora solo tiene la cohorte 12-04. Se rehace con las tres cohortes
**antes** de la primera ejecución real (después, la selección queda fijada en `run-rows.jsonl`):
```bash
node --import tsx scripts/pipeline/population.ts --lote 2 --cohort 12-04 --cohort 12-07 --cohort 12-11
```

**4. Noche: lote 2.**
```bash
node --import tsx scripts/pipeline/run.ts --lote 2 --cohort 12-04 --cohort 12-07 --cohort 12-11 --dry-run --check-budget
# 💸
scripts/night/run-lote.sh 2 --cohort 12-04 --cohort 12-07 --cohort 12-11
```
El 6-dic, con 37.736 tokens inferidos para las capturas 3 y 4, la estimación del lote 2 era de 121.824–128.954 llamadas (~5 h).
> **Nota:** es la estimación del 6-dic, con 37.736 tokens inferidos para las capturas 3 y 4. La captura 3 salió con 11.992
> (`data/raw/snapshots/cohorts-2026-12-07.jsonl`), así que se espera bastante menos. Manda el dry-run del 11.
El dry-run de esa tarde da la cifra real. Si no cabe, el script aborta: no lo fuerces y lo decidimos (plan B: muestrear la captura 4).


## Por la mañana

```bash
scripts/night/morning-check.sh 1      # o 2
node --import tsx scripts/spike-key.ts   # 💸 1 llamada a /key (scope spike): compara los créditos usados con el ledger
```

| Resultado | Qué hacer |
|---|---|
| **OK** | `node --import tsx scripts/pipeline/derive.ts --lote <n>` y `node --import tsx scripts/pipeline/derive-signals.ts --lote <n>` (0 llamadas). Después de los dos lotes: `node --import tsx scripts/pipeline/publish.ts --lotes 1,2` (dry-run) y lo revisamos antes de `--write`. |
| `exit_code=5` tras 6 reintentos | Más de una hora con 5xx, 408 o la red caída. Comprueba la conexión (`curl -sI https://pro-api.coingecko.com` no gasta créditos) y la status page de CoinGecko, espera y relanza **el mismo comando**: reanuda. |
| `exit_code=3` tras 3 reintentos | 429 persistente. Espera un rato y relanza **el mismo comando** (`run-lote.sh` con los mismos argumentos): reanuda donde iba. |
| `exit_code=1` | Error de verdad (ya no se usa para 5xx, 408 ni errores de red). Mira el final del log (`tail -50 logs/night-<n>-*.log`) y relanza **el mismo comando**, que reanuda. Si se repite, me lo pasas. |
| `exit_code=2` | Tope de presupuesto. **No relances.** Lo decidimos (plan B). |
| `secrets_check=FOUND` | No compartas el log. Avísame; habrá que ver qué línea es y, si la clave ha salido, rotarla. |
| No hay `.status` | El supervisor no terminó: el equipo se suspendió, WSL se cerró o Windows se reinició. Mira `ps -ef \| grep run-lote` y el final del log. Si no está corriendo, relanza el mismo comando. |
| `exit_code=0` pero quedan pendientes | Relanza el mismo comando y repite `morning-check`. |

Si una caída deja un bloque con el `pools/multi` de hace más de 1 h, se repite solo ese bloque (`docs/pipeline-plan.md` § f).
