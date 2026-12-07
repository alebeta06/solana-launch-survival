# FINDINGS — hallazgos candidatos a la UI

Regla (`CLAUDE.md`): todo hallazgo pasa por aquí, con su evidencia, **antes** de llegar a la UI. Alejandro lo revisa a diario.
Etiquetas: **[medido]** = sale directamente de una respuesta guardada; **[inferido]** = interpretación, puede estar equivocada;
**por verificar** = pregunta abierta, no se publica como hecho.

---

## F1 · Comisiones de transferencia de Token-2022 en los tokens de launchpads (censo on-chain, 2026-12-04)

**Estado: revisado (parcial: máximo de la comisión por verificar).** Revisión de Alejandro, 7-dic. Fuente: `docs/chain.md` (§ Extensiones peligrosas de Token-2022) y
`data/raw/rpc/census-2026-12-04.summary.json`. Censo de 39.708 mints (capturas 1 y 2) con `getMultipleAccounts`, leído el 2026-12-04
entre 19:27 y 19:28Z. Es una foto del estado on-chain en ese momento; no dice nada de cuándo se cobra ni de cuánto se ha cobrado.

### Qué se ha medido

| Cifra | Etiqueta | Evidencia |
|---|---|---|
| Mints con `transferFeeConfig` y comisión > 0 bps: **stonkfun 3.934 de 4.825 (81,5 %)** · **raydium-launchlab 295 de 4.325 (6,8 %)** · **meteora-dbc 252 de 15.494 (1,6 %)** · pump-fun, letsbonk-fun y bags-fm: **0**. Total: 4.481 de 39.708 (11,3 %). | [medido] | `chain.md`, primera tabla; `summary.json` → `per_launchpad.*.transferFee.bps_gt_0`. |
| Además, raydium-launchlab tiene 112 mints con la extensión pero con 0 bps. | [medido] | `summary.json` → `per_launchpad.raydium-launchlab.transferFee.bps_newer["0"]`. |
| Comisión configurada (bps; 100 bps = 1 %): stonkfun **100 bps** (3.699) o **300 bps** (235) · raydium-launchlab de 50 a 500 bps (la más común, 200 bps, en 141) · meteora-dbc de 50 a 300 bps (la más común, 175 bps, en 106). En ningún mint difiere la comisión vigente de la anterior. | [medido] | `summary.json` → `transferFee.bps_newer`, `older_ne_newer`. |
| **Destino de las comisiones** (`withdrawWithheldAuthority`, la cuenta que puede retirarlas): en stonkfun, **la misma dirección en los 3.934** (`5KXDF6QnqhBj72hDtJNkkpFaQVUfbFXNybMsp3DiK6tD`); en raydium-launchlab, 101 direcciones distintas; en meteora-dbc, 60. | [medido] | `summary.json` → `transferFee.withdraw_authority_distinct`, `withdraw_authority_top`. |
| **Autoridad que puede cambiar la comisión** (`transferFeeConfigAuthority`): stonkfun, **3.934 de 3.934** con autoridad (`WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh` en 3.858; `5KXDF6Qn…` en 76) · raydium-launchlab, **406 de 407** (`WLHv2UAZ…` en 404) · meteora-dbc, **0 de 252** (comisión fija). | [medido] | `summary.json` → `transferFee.config_authority_set`, `config_authority_top`. |
| **`transferHook` en 56 mints, todos de meteora-dbc (0,36 %)**: 51 con programa (9 programas distintos, el más común en 29) y la misma autoridad del hook (`FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM`); 5 con la extensión pero sin programa. En el resto de launchpads: 0. | [medido] | `chain.md`, primera tabla; `summary.json` → `per_launchpad.meteora-dbc.transferHook`. |
| `permanentDelegate`, `mintCloseAuthority` y `defaultAccountState`: 0 de 39.708. Mint o freeze authority activas: 0 de 39.708. | [medido] | `chain.md`; `summary.json` → `dangerous`, `mint_or_freeze_active_pct`. |

### Lectura (no es una acusación)

- [inferido] La comisión de transferencia es una función estándar de Token-2022: la configura quien crea el token o el launchpad.
  Que exista no implica mala fe. En raydium-launchlab es una opción del propio launchpad: según la doc de Raydium
  (https://docs.raydium.io/algorithms/token-2022-transfer-fees, leída el 2026-12-07), LaunchLab tiene un punto de entrada
  `InitializeWithToken2022` que "creates a Token-2022 base mint and optionally attaches a `TransferFeeConfig`". Lo que el dato muestra es que **en stonkfun casi todos los tokens cobran un 1–3 % por transferencia**,
  y que una autoridad común puede cambiar esa comisión. Eso no se ve mirando solo mint y freeze authority, que están revocadas en todos.
- [inferido] Que en stonkfun todas las comisiones vayan a una sola dirección hace pensar en una comisión de la plataforma, no del creador
  de cada token. No está verificado y no se debe presentar como hecho.
- [inferido] Un `transferHook` ejecuta un programa en cada transferencia. Que 51 mints compartan autoridad apunta a un mismo operador
  o herramienta. No se ha mirado qué hacen esos programas.

### Por verificar (antes de publicar nada sobre ello)

1. **Hasta cuánto puede subir la comisión la autoridad.** Lo que dice el código de Token-2022 (`process_set_transfer_fee`,
   `program/src/extension/transfer_fee/processor.rs`, consultado el 2026-12-04):
   - `SetTransferFee` lo firma la `transferFeeConfigAuthority`. Fija a la vez los bps y la comisión máxima por transferencia (`maximum_fee`).
   - Rechaza bps mayores que `MAX_FEE_BASIS_POINTS`.
   - El código de cálculo de comisiones contempla el caso de una tasa del 100 % (`ONE_IN_BASIS_POINTS`).

   **Valor en el código fuente:** `pub const MAX_FEE_BASIS_POINTS: u16 = 10_000;` en `interface/src/extension/transfer_fee/mod.rs`
   (línea 26) del repo `solana-program/token-2022`, crate `spl-token-2022-interface` 4.0.0, commit `7fd1ce6` (rama principal, 2026-12-07).
   `program/src/extension/transfer_fee/processor.rs` (crate `spl-token-2022` 12.0.0) rechaza bps mayores (líneas 47 y 91).
   **Sigue por verificar** que el programa desplegado en mainnet tenga ese mismo valor: es la rama principal, no la versión desplegada.
   Hasta confirmarlo, **la web NO dice "hasta el 100 %"**.
   La doc de Raydium dice solo que la autoridad puede cambiarla "within bounds", sin dar el límite.
2. **Cuándo se aplica un cambio.** Según la doc de Solana (https://solana.com/developers/guides/token-extensions/transfer-fee:
   `SetTransferFee` actualiza la comisión "newer", efectiva dos epochs después; fuente indicada por Alejandro, el 2026-12-07 la página
   devolvió 429 y no se ha podido releer) y el mismo código, la nueva comisión queda programada para **2 epochs después** del epoch en
   que se cambia (`epoch.saturating_add(2)`; comentario del código: "set two epochs ahead to avoid rug pulls at the end of an epoch").
   Hasta entonces sigue vigente la anterior (`get_epoch_fee`). [inferido] Con epochs de mainnet de ~2–3 días, serían unos 4–6 días de
   aviso. La duración del epoch no se ha medido.
3. Si el volumen que publica CoinGecko de estos tokens incluye la comisión retenida o no. Afecta a la comparación de volumen con los
   tokens sin comisión, y por tanto a la regla de "vivo".
4. Qué hacen los 9 programas de `transferHook` de meteora-dbc.
5. Si alguna autoridad ha cambiado ya la comisión de algún token (hoy, vigente = anterior en todos). Haría falta otra lectura del censo.

---

## F2 · La forma obvia frente a la forma correcta (megafilter y cola de 30 d, 2026-12-05)

**Estado: revisado** (Alejandro, 7-dic). Fuente: `docs/naive.md` § b, `data/raw/pipeline/naive/naive-counts.json` y `naive-summary.json`.
Se hizo con 150 llamadas (scope pipeline, pregunta `naive`). Es un solo día de calendario (T0 = 2026-12-05T19:01:31Z), con una ventana de
24 h (± 5 min) por edad. Las cifras de la cola de 30 d son **de pump-fun**: 99 de los 100 pools sorteados (el otro es de meteora-dbc y no
entra en ellas). n = 99 para la reserva y n = 50 con OHLCV para la actividad. El margen de estabilidad es 0 (provisional) y no se cuentan
los otros pools del token.

### Qué se ha medido

| Cifra | Etiqueta | Evidencia |
|---|---|---|
| **Pools que lista megafilter** de una ventana de 24 h, según la edad: **pump-fun 39.509 (1 d) · 4.553 (7 d) · 559 (14 d) · 216 (30 d)**; **meteora-dbc 1.990 · 51 · 119 · 2**. 0 pools fuera de ventana en las 8. | [medido] | `naive.md`, primera tabla; `naive-counts.json` → `windows[]` (última página y la siguiente vacía, con su raw). |
| **En meteora-dbc el conteo no baja con la edad de forma monótona**: hay 51 pools a 7 d y 119 a 14 d. | [medido] | Misma tabla. |
| **pump-fun, cola de 30 d, por reserva** (`reserve_in_usd` de la curva, de `pools/multi`): **95 de 99 > $0, 91 ≥ $100 y 83 ≥ $1.000**. Los 4 con $0 son los 4 graduados (su curva queda vacía al migrar). | [medido] | `naive-summary.json` → `groups.pump-fun.alive_by_reserve`. |
| **pump-fun, volumen 24 h > 0** (curva + destino): **24 de 99**, y 13 de esos 24 suman menos de $10. | [medido] | `groups.pump-fun.alive_by_volume_h24_gt0`; `rows[].volume_h24`. |
| **Reserva de una curva muerta frente a una nueva**: la mediana de las 99 curvas de 30 d es **$1.502** (p25 $1.251, p75 $1.658). Una curva de pump-fun recién creada tiene ~$1.600 (medido el día 1). | [medido] | `rows[].reserve_in_usd`; `spike.md` § g y § b. |
| **pump-fun, regla vigente y "activo ahora"**, en la misma tabla (n = 50): **muertos por la regla 50 de 50 · con reviviscencias 40 de 50 · activos ahora (alguna hora sostenida en las últimas 48 h) 11 de 50**. Por la regla, T ≤ 1 h en 14, ≤ 24 h en 29 y ≤ 7 d en 48. | [medido] | `groups.pump-fun.ohlcv_subset` → `status`, `with_revivals`, `active_now_sustained_last_48h`; `rows[].activity`. |
| **Otros pools del token, pump-fun:** 1 de 50 tokens tiene algún pool aparte de la curva y el destino (o = 1/50, cohorte 12-02). Contar solo curva + destino no cambia la cola de 30 d. | [medido] | `data/derived/htm/o-by-launchpad.json` → `e2e.by_launchpad.pump-fun` (`k_with_extra`, `o`). |
| **Reserva frente a actividad** (n = 50, umbral $0): por la regla, 47 vivos por reserva y muertos, 3 muertos por las dos y 0 vivos. Frente a "activo ahora": 10 vivos por las dos, 37 vivos por reserva e inactivos, 1 activo con reserva $0 (graduado: la actividad está en el destino) y 2 inactivos por las dos. Con $1.000 frente a "activo ahora": 9 · 29 · 2 · 10. | [medido] | `ohlcv_subset.confusion_reserve_vs_activity`, `confusion_reserve_vs_active_now`. |

### Lectura

- [inferido] 216 serían ~0,5 % de un día al ritmo actual de ~40.000/día; no conocemos cuántos se lanzaron hace 30 d. El denominador
  que vería un estudio hecho sobre la cola de megafilter no es la cohorte. (Esta cifra queda en la lectura, nunca en un titular.)
- Reviviscencias en la cola frente a la cohorte: ver F4.
- [inferido] En pump-fun, `reserve_in_usd` de la curva mide lo que queda en ella, no si alguien opera el token: una curva muerta
  conserva más o menos la reserva de una nueva.

### Por verificar

1. Que el conteo por edad se mantenga en otros días de calendario. Es una sola lectura, y el ritmo de lanzamientos cambia de un día a otro.
2. Por qué meteora-dbc no es monótona entre 7 y 14 d.

---

## F3 · `tokens/multi?include=top_pools` devuelve un solo pool por token (prueba H-TM, 2026-12-06)

**Estado: revisado** (Alejandro, 7-dic). Fuentes: `data/derived/htm/htm-report.{json,md}` (`scripts/pipeline/htm-compare.ts`, generado el
2026-12-06T18:40:25Z) y `data/derived/htm/o-by-launchpad.json` → `tokens_multi_top_pool` (`scripts/pipeline/o-measure.ts`, 0 llamadas).
Son 402 tokens: 102 de una muestra forzada hacia tokens con pools extra (`htm-sample.json`, no es una tasa) y 300 aleatorios, 50 por launchpad
(cohorte 12-02). Para cada token se pidieron `tokens/multi/{50 mints}?include=top_pools&include_inactive_source=true` y
`tokens/{mint}/pools?include_inactive_source=true`, con segundos o minutos de diferencia.

### Qué se ha medido

| Cifra | Etiqueta | Evidencia |
|---|---|---|
| **`top_pools` trae 1 solo pool en 402 de 402 tokens.** | [medido] | `htm-report.json` → `n.tm_single_top_pool`; `o-by-launchpad.json` → `tokens_multi_top_pool.single_top_pool`. |
| Ese pool es la curva en 289, el destino de la graduación en 103 y **otro pool en 10** (el token es la base en los 10). | [medido] | `tokens_multi_top_pool.by_role`. |
| **Los 10 son de meteora-dbc y su pool es de `pumpswap`** (4 de los aleatorios y 6 de la muestra forzada). | [medido] | `tokens_multi_top_pool.neither_curve_nor_destination[]` (mint, pool, dex). |
| Hay pools extra con volumen (token como base, ni curva ni destino, OHLCV > 0) en 43 tokens. **`tokens/multi` no lista ninguno de ellos en 33 de los 43**; `tokens/{mint}/pools` no pierde ninguno. | [medido] | `htm-report.json` → `n.with_volume_outside`, `decision.k_missed_by_tm`, `n.missed_by_tp`; lista en `discrepancies[]`. |

### Lectura

- **No es un fallo de CoinGecko:** la doc ya describe `top_pools` como "el pool más líquido". Es una **trampa de método**: el plural invita
  a usarlo como lista de pools del token. Si un estudio sacara los pools de cada token de ahí, perdería el volumen de los demás pools:
  aquí, 33 de los 43 tokens que lo tienen. En el informe al sponsor va, como mucho, como sugerencia de documentación.
- [inferido] En 10 tokens de meteora-dbc, el pool que CoinGecko da como principal no es el del launchpad ni su destino, sino uno de `pumpswap`
  creado aparte. Para esos tokens, la curva y el destino no cuentan toda la historia.
- Consecuencia para el pipeline (decisión de Alejandro, 6-dic): `tokens/{mint}/pools` para todos los tokens (`docs/pipeline-plan.md` § H-TM → Resultado).

### Por verificar

1. Si `top_pools` puede traer más de un pool en algún caso (en 402 de 402 trae uno).
2. Si los 10 pools de `pumpswap` son la migración real del token o un pool de terceros. No se ha mirado on-chain.

---

## F4 · Reviviscencias: 0 en la cohorte; en la cola de 30 d de megafilter, 10 de 45 a la misma edad (2026-12-06, edad igualada 2026-12-07)

**Estado: revisado** (Alejandro, 7-dic). Fuentes: `data/derived/test/revivals.json` (`scripts/pipeline/revivals.ts`, 0 llamadas), que lee
`data/raw/pilot/death-recompute.json`, `data/derived/test/{tokens,series}.jsonl` (`derive.ts`) y `data/raw/pipeline/naive/naive-summary.json`;
y `data/derived/test/revivals-age.json` (`scripts/pipeline/revivals-age.ts`, 0 llamadas), que reconstruye la serie horaria de la cola con el
OHLCV ya guardado (comprueba que reproduce `naive-summary.json` en 50 de 50) y la corta a las horas desde la creación que tiene la cohorte.
Reviviscencia = hora sostenida después de h\* + 48. "En riesgo" = muerto con más de 48 h observadas después de h\*. Regla principal
(X = $10), margen 0. La cola es solo de pump-fun.

### Qué se ha medido

| Cifra | Etiqueta | Evidencia |
|---|---|---|
| **Piloto: 1 de 186** muertos en riesgo reviven (0,5 %). Mediana de horas observadas después de h\* + 48: 69. | [medido] | `revivals.json` → `pilot` |
| **Prueba de punta a punta (run/test, 50 por launchpad, cohorte 12-02): 0 de 295** muertos en riesgo; **solo pump-fun: 0 de 49**. Horas observadas desde la creación: 95–260, mediana 159 (pump-fun: 96–259, mediana 183). | [medido] | `revivals-age.json` → `full_horizon`, `cohort_observed_hours` |
| Después de h\* + 48, en run/test: **38 de 295** tienen algún volumen, pero solo **1** tiene alguna hora con ≥ $1, y el **máximo de 24 h es $5,51** (una hora sostenida necesita $10). | [medido] | `revivals.json` → `cohort.after_quiet_window` |
| **Cola de 30 d de megafilter, horizonte completo (721–743 h): 40 de 50** con reviviscencias; los 50 muertos por la regla. | [medido] | `revivals-age.json` → `full_horizon.tail_pumpfun_30d`; F2 |
| **Comparación principal, edad igualada en la mediana de la cohorte (159 h): cola 10 de 45 frente a cohorte 0 de 295.** Fisher exacto bilateral: p = 6,4·10⁻¹⁰. | [medido] | `horizons.cohort_all_median`; `fisher_tests[0]` |
| **pump-fun con pump-fun, edad igualada en su mediana (183 h): cola 12 de 46 frente a cohorte 0 de 49.** Fisher exacto bilateral: p = 7,1·10⁻⁵. | [medido] | `horizons.cohort_pumpfun_median`; `fisher_tests[1]` |
| Edad igualada en el máximo de la cohorte (260 h): cola 17 de 49 frente a 0 de 295 (pump-fun: 0 de 49). **Advertencia: favorece a la cola**, que se observa entera hasta 260 h; la mitad de la cohorte se observa menos de 159 h. | [medido] | `horizons.cohort_all_max` |

### Lectura

- [inferido] En la cohorte, lo que queda después de la muerte es polvo: hay volumen, pero no llega al umbral de una hora sostenida.
- [inferido] **Parte de la diferencia era la edad**: con la edad igualada, la cola pasa de 40 de 50 a 10 de 45. **El resto no se explica
  por la edad**: la cohorte sigue en 0, también pump-fun con pump-fun.
- [inferido] Es coherente con que megafilter seleccione a los que reviven, pero **no se puede descartar un efecto del periodo**: la cola
  nació a principios de noviembre y la cohorte, a finales. Este dato no permite afirmar cuál de las dos es la causa.

### Por verificar

1. Con la descarga final (lotes 1 y 2, n mucho mayor) se repite la comparación de la cohorte a la misma edad.
2. n pequeño: 295 y 186 en la cohorte, 45–50 en la cola, y la cola es solo de pump-fun.
