# Contraste con la cadena (Helius) — censo de mints del 2026-12-04

**Censo**: `getMultipleAccounts` (jsonParsed) de **todos los mints únicos** de las capturas 1 y 2 (`cohorts-2026-12-02.jsonl` +
`cohorts-2026-12-04.jsonl`): **39.708 mints**, cada uno en un solo launchpad. Incluye los 300 del piloto: la exclusión del piloto se aplica
a las cifras de supervivencia y señales, no a este censo. Leído el 2026-12-04 entre 19:27:19 y 19:28:48Z, slots 477.491.024–477.491.440.

**Convenciones** (las mismas de `docs/spike.md`)
- **[medido]**: sale directamente de una respuesta guardada. **[inferido]**: es una interpretación y puede estar equivocada.
- Abreviatura: `GMA(lote)` = `getMultipleAccounts([≤ 100 mints], {"encoding":"jsonParsed"})` (Helius: máximo 100 cuentas por llamada).
  Los lotes van en orden alfabético de mint. **La posición i de `value` corresponde al mint i del lote**: se comprueba elemento a elemento,
  `null` = la cuenta no existe, y si la respuesta tuviera un número de elementos distinto del lote, el script aborta.
- Raw: `rpc/contrast/2026-12-04T19-27-19-696Z_0001` … `rpc/contrast/2026-12-04T19-28-48-832Z_0398`, relativos a `data/raw/`
  (el orden real es el número de secuencia `_NNNN_`, no el nombre). Cada fila del censo lleva su `raw_file` y su `index_in_batch`.
- Scripts: `scripts/rpc/census.ts plan|run <día> <cohortes>` (con red, se puede reanudar) y `scripts/rpc/census-analyze.ts <día>` (sin red).
- Salidas: `data/raw/rpc/census-2026-12-04.jsonl` (una línea por mint) y `census-2026-12-04.summary.json` (todas las cifras de este documento).

**Llamadas** (ledger `data/raw/rpc/ledger.jsonl`, scope `rpc`): **398 de `contrast`** (398 × 200, sin reintentos ni errores JSON-RPC)
más 1 de `meta` (la del 2026-12-04, `getAccountInfo`) → **399 de 5.000**.

---

## Extensiones peligrosas de Token-2022 (lo primero)

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **`transferFeeConfig` en 4.593 de 39.708 mints (11,57 %), 4.481 con comisión > 0.** Por launchpad: **stonkfun 3.934 de 4.825 (81,53 %)**, todos > 0 (100 bps en 3.699; 300 bps en 235) · **raydium-launchlab 407 de 4.325 (9,41 %)**, 295 > 0 (de 50 a 500 bps; el valor más común, 200 bps en 141) y 112 a 0 bps · **meteora-dbc 252 de 15.494 (1,63 %)**, todos > 0 (de 50 a 300 bps; el más común, 175 bps en 106). En ninguno difiere la comisión vigente de la anterior. En pump-fun, letsbonk-fun y bags-fm: 0. | `summary.json` → `per_launchpad.*.transferFee`. Ejemplos: stonkfun `121nDtrTZ1evn7GHvZZiX6anQb3h3EmUxnaf5rpNY7SL` (100 bps) → `GMA` `rpc/contrast/2026-12-04T19-27-19-696Z_0001`, índice 0; raydium-launchlab `13SYa34NAUqHqWE6a3p7MAv5KASroLnTDmhx61gYCDRv` (200 bps) → `…_0001`, índice 69; meteora-dbc `21DTWK3otZkHhhYwpZVwriT29EK5Z7hQkztsabRitG4L` (275 bps) → `…_0002`, índice 81. Más en `summary.json` → `dangerous_examples`. | [inferido] Una comisión del 1–3 % en cada transferencia es un coste de salida que no aparece como "autoridad activa". Para el estudio: hay que ver si el volumen de CoinGecko de estos tokens incluye la comisión o no. |
| [medido] **Quién puede cambiar la comisión** (`transferFeeConfigAuthority`): **stonkfun, 3.934 de 3.934 con autoridad** (`WLHv2UAZ…` en 3.858; `5KXDF6Qn…` en 76) · **raydium-launchlab, 406 de 407** (`WLHv2UAZ…` en 404) · **meteora-dbc, 0 de 252** (fija). **Quién la cobra** (`withdrawWithheldAuthority`): en stonkfun **una sola dirección para los 3.934** (`5KXDF6Qn…`); en raydium-launchlab, 101 direcciones distintas; en meteora-dbc, 60. | `summary.json` → `transferFee.config_authority_top`, `withdraw_authority_*`. | [inferido] En Token-2022, quien tiene la `transferFeeConfigAuthority` puede cambiar la comisión (el cambio entra en vigor 2 epochs después). stonkfun y raydium-launchlab comparten la misma autoridad (`WLHv2UAZ…`); puede que stonkfun use la infraestructura de LaunchLab, pero sin verificar. En stonkfun, las comisiones de todos los tokens van a una sola dirección: parece una comisión de la plataforma, no del creador (sin verificar). |
| [medido] **`transferHook` en 56 mints, todos de meteora-dbc (0,36 %).** 51 con programa y 5 con `programId: null` (extensión presente pero sin hook). Hay 9 programas distintos; el más común, `ztGUZWChrP5STVFqHXFkgU3hbhc7fJM1sERfN6jdoor`, en 29. La autoridad del hook es la misma en los 51: `FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM`. 28 de los 29 mints con el hook `ztGU…door` acaban también en `door`. | `summary.json` → `per_launchpad.meteora-dbc.transferHook`. Ejemplos: `28vyzKi8RqZ23SCe6oMkUNDYPJewT6cZciHR6QcXdoor` → `…_0007`, índice 0; `21SYhrSE7dG4k6YPrrpbk7QV8ipEskgspWYxvmFWorLd` → `…_0002`, índice 92; `24TytyBuU2Ngu2tdabK7HNzafp5uXoALDyaXzBuJUT1y` → `…_0004`, índice 28. | [inferido] Un hook ejecuta código arbitrario en cada transferencia y puede bloquearlas: es la extensión más peligrosa del censo. Una sola autoridad y mints con el mismo sufijo apuntan a un único operador o herramienta (sin verificar). Qué hacen esos 9 programas no se ha mirado. |
| [medido] **`permanentDelegate`, `mintCloseAuthority` y `defaultAccountState`: 0 en los 39.708.** | `summary.json` → `per_launchpad.*.dangerous`. | — |

## Programa del mint y extensiones, por launchpad

| Launchpad | n | Token-2022 | `metadataPointer` + `tokenMetadata` | `transferFeeConfig` | `transferHook` | Metadatos modificables (`updateAuthority`) | Decimales |
|---|---|---|---|---|---|---|---|
| pump-fun | 12.585 | **99,17 %** (105 SPL clásico) | 99,17 % | 0 | 0 | 0 | 6 |
| meteora-dbc | 15.494 | 87,90 % | 87,90 % | 1,63 % | 0,36 % | 29 | 6 (9 en 132; 8 en 9) |
| stonkfun | 4.825 | **100 %** | 100 % | **81,53 %** | 0 | **4.825 (100 %)** | 6 |
| raydium-launchlab | 4.325 | 35,28 % | 35,28 % | 9,41 % | 0 | 1.526 (todos los Token-2022) | 6 |
| letsbonk-fun | 1.331 | 0,45 % (6) | 0,45 % | 0 | 0 | 6 | 6 |
| bags-fm | 1.148 | **0 %** | 0 | 0 | 0 | 0 | 6 (626) · 9 (522) |
| **Total** | **39.708** | **81,74 %** | 81,74 % | 11,57 % | 0,14 % | 6.386 | |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Existen los 39.708** (ninguna posición `null`) y **los 39.708 son cuentas `mint` inicializadas** de SPL Token o Token-2022. | `summary.json` → `not_exists`, `not_a_mint`. | — |
| [medido] **Mint o freeze authority activas: 0 de 39.708 (0 %) en los 6 launchpads.** | `summary.json` → `mint_or_freeze_active_pct`. | [inferido] Se confirma en la cadena lo que CoinGecko indicaba en § f: la señal no discrimina. El riesgo de "autoridad" está en las extensiones de arriba, no en mint/freeze. |
| [medido] **El programa depende del launchpad**: pump-fun y stonkfun son prácticamente todo Token-2022; bags-fm, todo SPL clásico; letsbonk-fun, casi todo SPL clásico; raydium-launchlab y meteora-dbc, mezclados (35 % y 88 %). | `summary.json` → `program`. | [inferido] Como candidata a señal de P1, el programa estará muy correlacionado con el launchpad. Dentro de raydium-launchlab y meteora-dbc sí varía, y ahí puede aportar algo. |
| [medido] **Metadatos modificables** (`tokenMetadata.updateAuthority` no nula): 6.386 mints. Todos los de stonkfun, todos los Token-2022 de raydium-launchlab, 29 de meteora-dbc (que además tienen `metadataPointer.authority`) y los 6 Token-2022 de letsbonk-fun. En pump-fun: 0. | `summary.json` → `metadata_update_authority_set`. | [inferido] Quien tenga esa autoridad puede cambiar el nombre, el símbolo y la URI del token. No es un riesgo de fondos, pero sí de suplantación. |
| [medido] Los valores de `maximumFee` iguales al máximo de u64 (538 mints: raydium-launchlab 286 y meteora-dbc 252) **se guardan redondeados** en el `.jsonl` del censo, porque JSON.parse los convierte a número de JS. El valor exacto está en el raw. | `summary.json` → `max_fee_u64_max`; raw. | Si se usa `maximumFee` para algo más que "sin tope", hay que leerlo como texto. |

## Contraste (b): CoinGecko frente a la cadena en mint y freeze authority (muestra f, 120 tokens)

CoinGecko: `TI(m)` de la muestra f (spike § f), leída el 2026-12-03 entre 18:08 y 18:09Z (`spike/f/index-f-2026-12-03T18-09-32-299Z.json`).
Cadena: este censo (2026-12-04, ~25 h después). Los 120 están en el censo.

| CoinGecko | Cadena | mint authority | freeze authority |
|---|---|---|---|
| `"no"` | revocada (`null`) | **79** | **79** |
| `null` | revocada (`null`) | **41** | **41** |
| cualquiera | **activa** | **0** | **0** |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Hay concordancia total: CoinGecko no se equivoca en ningún caso, pero en 41 de 120 no responde.** **Los 41 tokens que CoinGecko da como `null` tienen en la cadena las dos autoridades revocadas**, igual que los 79 con `"no"`. Por launchpad, los 41 son: stonkfun 17 · letsbonk-fun 14 · pump-fun 6 · raydium-launchlab 3 · meteora-dbc 1. En la cadena, 24 son Token-2022 y 17 SPL clásico. | `summary.json` → `contrast_f` (`mint_authority`, `freeze_authority`, `cg_null_both`, `rows` con el raw de cada lado). | [inferido] En CoinGecko, `null` significa "sin dato", no "activa". Mostrarlo como riesgo sería un error. |
| [medido] El `null` no se explica por el programa: con `"no"` hay 40 SPL clásico y 39 Token-2022, y con `null`, 17 y 24. En stonkfun, 12 de los 17 `null` tienen `transferFeeConfig`, pero también hay `null` sin esa extensión. | `summary.json` → `contrast_f.cg_no_by_program`, `rows`. | [inferido] Parece que depende de qué tokens ha procesado CoinGecko, no del token en sí (el `null` se concentra en stonkfun y letsbonk-fun). Sin verificar. |
| [inferido] Las dos lecturas están separadas ~25 h. Mint y freeze authority no se pueden reactivar una vez revocadas, así que una autoridad revocada el 4-dic pudo estar activa el 3-dic, pero no al revés. Como los launchpads las revocan al crear el token, la diferencia no debería afectar. | — | No se ha comprobado con transacciones históricas. |

## Pendiente

- **(c) Top holders de CoinGecko frente a `getTokenLargestAccounts`** (no se ha hecho).
- **Qué hacen los 9 programas de `transferHook`** de meteora-dbc, y si el volumen de los tokens con comisión de transferencia es comparable con el resto.
- **Programa y extensiones como señales de P1**: se fijan al crear el token, así que no hay sesgo de tiempo inmortal. Ojo: en pump-fun, stonkfun y bags-fm el programa no varía.
