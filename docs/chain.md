# Contraste con la cadena (Helius) — censo de mints (2026-12-04 y 2026-12-07)

**Censo**: `getMultipleAccounts` (jsonParsed) de **todos los mints únicos** de las capturas 1, 2 y 3 (`cohorts-2026-12-02.jsonl`,
`cohorts-2026-12-04.jsonl` y `cohorts-2026-12-07.jsonl`), en dos lecturas: **39.708 mints** el 2026-12-04 (19:27:19–19:28:48Z, slots
477.491.024–477.491.440) y **11.992** el 2026-12-07 (20:41:02–20:41:29Z, slots 478.725.509–478.725.633), solo los que faltaban. Unión:
**51.700 mints**, sin repetidos ni conflictos, cada uno en un solo launchpad y leído una sola vez (en su primer censo). Incluye los 300
del piloto: la exclusión del piloto se aplica a las cifras de supervivencia y señales, no a este censo.

**Convenciones** (las mismas de `docs/spike.md`)
- **[medido]**: sale directamente de una respuesta guardada. **[inferido]**: es una interpretación y puede estar equivocada.
- Abreviatura: `GMA(lote)` = `getMultipleAccounts([≤ 100 mints], {"encoding":"jsonParsed"})` (Helius: máximo 100 cuentas por llamada).
  Los lotes van en orden alfabético de mint. **La posición i de `value` corresponde al mint i del lote**: se comprueba elemento a elemento,
  `null` = la cuenta no existe, y si la respuesta tuviera un número de elementos distinto del lote, el script aborta.
- Raw: `rpc/contrast/2026-12-04T19-27-19-696Z_0001` … `…_0398` y `rpc/contrast/2026-12-07T20-41-02-683Z_0001` … `2026-12-07T20-41-29-427Z_0120`,
  relativos a `data/raw/` (el orden real es el número de secuencia `_NNNN_`, no el nombre). Cada fila del censo lleva su `raw_file` y su `index_in_batch`.
- Scripts: `scripts/rpc/census.ts plan|run <día> <cohortes>` (con red; se salta los mints que ya están en algún censo) y
  `scripts/rpc/census-analyze.ts` (sin red: resume la unión de todos los `census-*.jsonl`, con un bloque `by_date` por censo).
- Salidas: `data/raw/rpc/census-2026-12-04.jsonl` y `census-2026-12-07.jsonl` (una línea por mint) y **`census-union.summary.json`
  (todas las cifras de este documento salvo donde se indica otra fuente)**. `census-2026-12-04.summary.json` es el resumen antiguo
  del primer censo, generado por la versión anterior de `census-analyze.ts`.
- pda/wallet: `src/chain/ed25519.ts` (la misma comprobación que `PublicKey.isOnCurve`): **pda** = fuera de la curva ed25519, no tiene
  clave privada; **wallet** = sobre la curva, *puede* ser la clave de una persona o una cuenta creada en una dirección de par de claves.

**Llamadas** (ledger `data/raw/rpc/ledger.jsonl`, scope `rpc`): **518 de `contrast`** (398 el 4-dic y 120 el 7-dic, todas 200, sin
reintentos ni errores JSON-RPC) más 1 de `meta` → **519 de 5.000**.

---

## Extensiones peligrosas de Token-2022 (lo primero)

Descriptivo del estado on-chain, no una señal testeada (ver `docs/FINDINGS.md` F1).

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **`transferFeeConfig` en 5.617 de 51.700 mints (10,86 %), 5.450 con comisión > 0 (10,54 %).** Por launchpad: **stonkfun 4.870 de 5.954 (81,79 %)**, todos > 0 (100 bps en 4.564; 300 bps en 306) · **raydium-launchlab 476 de 5.286 (9,00 %)**, 309 > 0 (de 50 a 500 bps; el valor más común, 200 bps en 146) y 167 a 0 bps · **meteora-dbc 271 de 20.581 (1,32 %)**, todos > 0 (de 50 a 300 bps; el más común, 175 bps en 114). En ninguno difieren la comisión vigente y la anterior (ni bps ni `maximumFee`). En pump-fun, letsbonk-fun y bags-fm: 0. | `per_launchpad.*.transferFee`. Ejemplos (censo del 4-dic): stonkfun `121nDtrTZ1evn7GHvZZiX6anQb3h3EmUxnaf5rpNY7SL` (100 bps) → `GMA` `rpc/contrast/2026-12-04T19-27-19-696Z_0001`, índice 0; raydium-launchlab `13SYa34NAUqHqWE6a3p7MAv5KASroLnTDmhx61gYCDRv` (200 bps) → `…_0001`, índice 69; meteora-dbc `21DTWK3otZkHhhYwpZVwriT29EK5Z7hQkztsabRitG4L` (275 bps) → `…_0002`, índice 81. | [inferido] Una comisión del 1–3 % en cada transferencia es un coste de salida que no aparece como "autoridad activa". Para el estudio: hay que ver si el volumen de CoinGecko de estos tokens incluye la comisión o no. |
| [medido] **Tope por transferencia** (`maximumFee` exacto, leído del raw), en los mints con comisión > 0: meteora-dbc, el máximo de u64 (18446744073709551615) en los 271 · stonkfun, 10¹⁵ en los 4.870 · raydium-launchlab, el máximo de u64 en 179, 10¹⁵ en 112 y entre 10¹² y 2,25·10¹³ en 18. | `transferFee.maximum_fee_newer_exact_bps_gt_0`. | [inferido] Con 6 decimales, 10¹⁵ unidades son 10⁹ tokens: en la práctica, ni ese tope ni el máximo de u64 limitan. No se ha comparado con el supply. |
| [medido] **Quién puede cambiar la comisión** (`transferFeeConfigAuthority`): **stonkfun, 4.870 de 4.870** (la pda `WLHv2UAZ…` en 4.773; la wallet `5KXDF6Qn…` en 90; la pda `C4Ly47vC…` en 7) · **raydium-launchlab, 475 de 476** (la pda `WLHv2UAZ…` en 472; otra pda en 1; la wallet `5KXDF6Qn…` en 1; `1nc1nerator111…` en 1) · **meteora-dbc, 0 de 271** (fija). **Quién la retira** (`withdrawWithheldAuthority`): en stonkfun **una sola wallet para los 4.870** (`5KXDF6Qn…`); en raydium-launchlab, 110 direcciones (105 wallets, 5 pdas); en meteora-dbc, 62 (59 wallets, 3 pdas). | `transferFee.config_authority_top`, `config_authority_class`, `withdraw_authority_class`, `top_authorities`. | [inferido] En Token-2022, quien tiene la `transferFeeConfigAuthority` puede cambiar la comisión (entra en vigor 2 epochs después); si es una pda, depende de la lógica del programa que la deriva, que no se ha revisado. stonkfun y raydium-launchlab comparten la misma pda (`WLHv2UAZ…`): puede que stonkfun use la infraestructura de LaunchLab, sin verificar. En stonkfun, lo cobrado va a una sola dirección: parece una comisión de la plataforma, no del creador (sin verificar). "wallet" no prueba que la controle una persona. |
| [medido] **`transferHook` en 61 mints, todos de meteora-dbc (0,30 %).** 54 con programa y 7 con `programId: null` (extensión presente pero sin hook). Hay 9 programas distintos; el más común, `ztGUZWChrP5STVFqHXFkgU3hbhc7fJM1sERfN6jdoor`, en 29. La authority del hook es la misma en los 54: `FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM`, **una pda**. 28 de los 29 mints con el hook `ztGU…door` acaban también en `door` (contado en `census-*.jsonl`). | `per_launchpad.meteora-dbc.transferHook`. Ejemplos (censo del 4-dic): `28vyzKi8RqZ23SCe6oMkUNDYPJewT6cZciHR6QcXdoor` → `…_0007`, índice 0; `21SYhrSE7dG4k6YPrrpbk7QV8ipEskgspWYxvmFWorLd` → `…_0002`, índice 92; `24TytyBuU2Ngu2tdabK7HNzafp5uXoALDyaXzBuJUT1y` → `…_0004`, índice 28. | [inferido] Un hook ejecuta código arbitrario en cada transferencia y puede bloquearlas: es la extensión más peligrosa del censo. Una sola authority (una pda, gestionada por un programa) y mints con el mismo sufijo apuntan a una misma herramienta (sin verificar). Qué hacen esos 9 programas no se ha mirado. |
| [medido] **`permanentDelegate`, `mintCloseAuthority` y `defaultAccountState`: 0 en los 51.700.** | `per_launchpad.*.dangerous`. | — |

## Programa del mint y extensiones, por launchpad

| Launchpad | n | Token-2022 | `metadataPointer` + `tokenMetadata` | `transferFeeConfig` | `transferHook` | Metadatos modificables (`updateAuthority`) | Decimales |
|---|---|---|---|---|---|---|---|
| pump-fun | 16.912 | **99,05 %** (160 SPL clásico) | 99,05 % | 0 | 0 | 0 | 6 |
| meteora-dbc | 20.581 | 87,99 % | 87,99 % | 1,32 % | 0,30 % | 50 | 6 (9 en 146; 8 en 9) |
| stonkfun | 5.954 | **100 %** | 100 % | **81,79 %** | 0 | **5.954 (100 %)** | 6 |
| raydium-launchlab | 5.286 | 30,84 % | 30,84 % | 9,00 % | 0 | 1.630 (todos los Token-2022) | 6 |
| letsbonk-fun | 1.492 | 0,54 % (8) | 0,54 % | 0 | 0 | 8 | 6 |
| bags-fm | 1.475 | **0 %** | 0 | 0 | 0 | 0 | 6 (899) · 9 (576) |
| **Total** | **51.700** | **82,11 %** | 82,11 % | 10,86 % | 0,12 % | 7.642 | |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Existen los 51.700** (ninguna posición `null`) y **los 51.700 son cuentas `mint` inicializadas** de SPL Token o Token-2022. | `per_launchpad.*.not_exists`, `not_a_mint`. | — |
| [medido] **Mint o freeze authority activas: 0 de 51.700 (0 %) en los 6 launchpads.** | `per_launchpad.*.mint_or_freeze_active_pct` (en consola, `mintOrFreezeActive%`). | [inferido] Se confirma en la cadena lo que CoinGecko indicaba en § f: la señal no discrimina. El riesgo de "autoridad" está en las extensiones de arriba, no en mint/freeze. |
| [medido] **El programa depende del launchpad**: pump-fun y stonkfun son prácticamente todo Token-2022; bags-fm, todo SPL clásico; letsbonk-fun, casi todo SPL clásico; raydium-launchlab y meteora-dbc, mezclados (31 % y 88 %). | `per_launchpad.*.program`. | [inferido] Como candidata a señal de P1, el programa estará muy correlacionado con el launchpad. Dentro de raydium-launchlab y meteora-dbc sí varía, y ahí puede aportar algo. |
| [medido] **Metadatos modificables** (`tokenMetadata.updateAuthority` no nula): 7.642 mints. Todos los de stonkfun, todos los Token-2022 de raydium-launchlab, 50 de meteora-dbc (que además tienen `metadataPointer.authority`) y los 8 Token-2022 de letsbonk-fun. En pump-fun: 0. | `per_launchpad.*.metadata_update_authority_set`, `metadata_pointer_authority_set`. | [inferido] Quien tenga esa autoridad puede cambiar el nombre, el símbolo y la URI del token. No es un riesgo de fondos, pero sí de suplantación. |
| [medido] `maximumFee` es un u64: en las filas del censo del 4-dic se guardó redondeado (JSON.parse lo convierte a número de JS; el máximo de u64 queda como 18446744073709552000). Desde el 7-dic, `census.ts` lo guarda exacto como texto (`olderMaximumFee`, `newerMaximumFee`), y `census-analyze.ts` lo lee siempre exacto del raw. | `scripts/rpc/lib/census-lib.ts` (`parseRawExact`), `tests/census-lib.test.ts`. | — |

## Contraste (b): CoinGecko frente a la cadena en mint y freeze authority (muestra f, 120 tokens)

CoinGecko: `TI(m)` de la muestra f (spike § f), leída el 2026-12-03 entre 18:08 y 18:09Z (`spike/f/index-f-2026-12-03T18-09-32-299Z.json`).
Cadena: el censo del 2026-12-04 (~25 h después). Los 120 están en ese censo (`contrast_f.found_by_census_day`).

| CoinGecko | Cadena | mint authority | freeze authority |
|---|---|---|---|
| `"no"` | revocada (`null`) | **79** | **79** |
| `null` | revocada (`null`) | **41** | **41** |
| cualquiera | **activa** | **0** | **0** |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Hay concordancia total: CoinGecko no se equivoca en ningún caso, pero en 41 de 120 no responde.** **Los 41 tokens que CoinGecko da como `null` tienen en la cadena las dos autoridades revocadas**, igual que los 79 con `"no"`. Por launchpad, los 41 son: stonkfun 17 · letsbonk-fun 14 · pump-fun 6 · raydium-launchlab 3 · meteora-dbc 1. En la cadena, 24 son Token-2022 y 17 SPL clásico. | `census-union.summary.json` → `contrast_f` (`mint_authority`, `freeze_authority`, `cg_null_both`, `rows` con el raw de cada lado). | [inferido] En CoinGecko, `null` significa "sin dato", no "activa". Mostrarlo como riesgo sería un error. |
| [medido] El `null` no se explica por el programa: con `"no"` hay 40 SPL clásico y 39 Token-2022, y con `null`, 17 y 24. En stonkfun, 12 de los 17 `null` tienen `transferFeeConfig`, pero también hay `null` sin esa extensión. | `census-union.summary.json` → `contrast_f.cg_no_by_program`, `rows`. | [inferido] Parece que depende de qué tokens ha procesado CoinGecko, no del token en sí (el `null` se concentra en stonkfun y letsbonk-fun). Sin verificar. |
| [inferido] Las dos lecturas están separadas ~25 h. Mint y freeze authority no se pueden reactivar una vez revocadas, así que una autoridad revocada el 4-dic pudo estar activa el 3-dic, pero no al revés. Como los launchpads las revocan al crear el token, la diferencia no debería afectar. | — | No se ha comprobado con transacciones históricas. |

## Pendiente

- **(c) Top holders de CoinGecko frente a `getTokenLargestAccounts`** (no se ha hecho).
- **Qué hacen los 9 programas de `transferHook`** de meteora-dbc, qué programas derivan las pdas `WLHv2UAZ…` y `FhVo3mqL…`, y si el volumen de los tokens con comisión de transferencia es comparable con el resto.
- **Programa y extensiones como señales de P1**: se fijan al crear el token, así que no hay sesgo de tiempo inmortal. Ojo: en pump-fun, stonkfun y bags-fm el programa no varía.
