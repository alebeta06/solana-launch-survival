# Contraste con la cadena (Helius) — censo de mints (2026-12-04, 2026-12-07 y 2026-12-11)

**Censo**: `getMultipleAccounts` (jsonParsed) de **todos los mints únicos** de las capturas 1 a 4 (`cohorts-2026-12-02.jsonl`,
`cohorts-2026-12-04.jsonl`, `cohorts-2026-12-07.jsonl` y `cohorts-2026-12-11.jsonl`), en tres lecturas: **39.708 mints** el 2026-12-04
(19:27:19–19:28:48Z, slots 477.491.024–477.491.440), **11.992** el 2026-12-07 (20:41:02–20:41:29Z, slots 478.725.509–478.725.633) y
**16.913** el 2026-12-11 (19:04:16–19:04:50Z, slots 480.312.921–480.313.075), en cada lectura solo los que faltaban. Unión:
**68.613 mints**, sin repetidos ni conflictos, cada uno en un solo launchpad y leído una sola vez (en su primer censo). Incluye los 300
del piloto: la exclusión del piloto se aplica a las cifras de supervivencia y señales, no a este censo.
*Actualizado el 2026-12-12 con el censo del 11-dic; hasta entonces era la unión de los dos primeros (51.700 mints).*

**Convenciones** (las mismas de `docs/spike.md`)
- **[medido]**: sale directamente de una respuesta guardada. **[inferido]**: es una interpretación y puede estar equivocada.
- Abreviatura: `GMA(lote)` = `getMultipleAccounts([≤ 100 mints], {"encoding":"jsonParsed"})` (Helius: máximo 100 cuentas por llamada).
  Los lotes van en orden alfabético de mint. **La posición i de `value` corresponde al mint i del lote**: se comprueba elemento a elemento,
  `null` = la cuenta no existe, y si la respuesta tuviera un número de elementos distinto del lote, el script aborta.
- Raw: `rpc/contrast/2026-12-04T19-27-19-696Z_0001` … `…_0398`, `rpc/contrast/2026-12-07T20-41-02-683Z_0001` … `2026-12-07T20-41-29-427Z_0120`
  y `rpc/contrast/2026-12-11T19-04-16-603Z_0001` … `2026-12-11T19-04-50-397Z_0170`, relativos a `data/raw/` (el orden real es el número de
  secuencia `_NNNN_`, no el nombre). Cada fila del censo lleva su `raw_file` y su `index_in_batch`.
- Scripts: `scripts/rpc/census.ts plan|run <día> <cohortes>` (con red; se salta los mints que ya están en algún censo) y
  `scripts/rpc/census-analyze.ts` (sin red: resume la unión de todos los `census-*.jsonl`, con un bloque `by_date` por censo).
- Salidas: `data/raw/rpc/census-2026-12-04.jsonl`, `census-2026-12-07.jsonl` y `census-2026-12-11.jsonl` (una línea por mint) y
  **`census-union.summary.json` (todas las cifras de este documento salvo donde se indica otra fuente;** regenerado el 2026-12-12 con
  `census-analyze.ts`, idéntico al del 11-dic salvo `generated_at`). `census-2026-12-04.summary.json` es el resumen antiguo del primer
  censo, generado por la versión anterior de `census-analyze.ts`.
- pda/wallet: `src/chain/ed25519.ts` (la misma comprobación que `PublicKey.isOnCurve`): **pda** = fuera de la curva ed25519, no tiene
  clave privada; **wallet** = sobre la curva, *puede* ser la clave de una persona o una cuenta creada en una dirección de par de claves.

**Llamadas** (ledger `data/raw/rpc/ledger.jsonl`, scope `rpc`): **688 de `contrast`** (398 el 4-dic, 120 el 7-dic y 170 el 11-dic, todas
200, sin reintentos ni errores JSON-RPC) más 1 de `meta` → **689 de 5.000**.

---

## Extensiones peligrosas de Token-2022 (lo primero)

Descriptivo del estado on-chain, no una señal testeada (ver `docs/FINDINGS.md` F1).

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **`transferFeeConfig` en 6.512 de 68.613 mints (9,49 %), 6.293 con comisión > 0 (9,17 %).** Por launchpad: **stonkfun 5.539 de 6.937 (79,85 %)**, todos > 0 (100 bps en 5.124; 300 bps en 415) · **raydium-launchlab 565 de 7.152 (7,90 %)**, 346 > 0 (4,84 %; de 50 a 500 bps; el valor más común, 200 bps en 155) y 219 a 0 bps · **meteora-dbc 408 de 27.920 (1,46 %)**, todos > 0 (de 50 a 700 bps; el más común, 175 bps en 218). En ninguno difieren la comisión vigente y la anterior (ni bps ni `maximumFee`). En pump-fun, letsbonk-fun y bags-fm: 0. Por censo (stonkfun · raydium-launchlab · meteora-dbc, comisión > 0): el 4-dic, 3.934 · 295 · 252; el 7-dic, 936 · 14 · 19; el 11-dic, 669 · 37 · 137. | `per_launchpad.*.transferFee`; `by_date`. Ejemplos (censo del 4-dic): stonkfun `121nDtrTZ1evn7GHvZZiX6anQb3h3EmUxnaf5rpNY7SL` (100 bps) → `GMA` `rpc/contrast/2026-12-04T19-27-19-696Z_0001`, índice 0; raydium-launchlab `13SYa34NAUqHqWE6a3p7MAv5KASroLnTDmhx61gYCDRv` (200 bps) → `…_0001`, índice 69; meteora-dbc `21DTWK3otZkHhhYwpZVwriT29EK5Z7hQkztsabRitG4L` (275 bps) → `…_0002`, índice 81. | [inferido] Una comisión del 1–3 % en cada transferencia es un coste de salida que no aparece como "autoridad activa". Para el estudio: hay que ver si el volumen de CoinGecko de estos tokens incluye la comisión o no. |
| [medido] **Tope por transferencia** (`maximumFee` exacto, leído del raw), en los mints con comisión > 0: meteora-dbc, el máximo de u64 (18446744073709551615) en los 408 · stonkfun, 10¹⁵ en los 5.539 · raydium-launchlab, el máximo de u64 en 205, 10¹⁵ en 122 y entre 10¹² y 2,25·10¹³ en 19. | `transferFee.maximum_fee_newer_exact_bps_gt_0`. | [inferido] Con 6 decimales, 10¹⁵ unidades son 10⁹ tokens: en la práctica, ni ese tope ni el máximo de u64 limitan. No se ha comparado con el supply. |
| [medido] **Quién puede cambiar la comisión** (`transferFeeConfigAuthority`): **stonkfun, 5.539 de 5.539** (la pda `WLHv2UAZ…` en 5.429; la wallet `5KXDF6Qn…` en 103, 91 a 100 bps y 12 a 300 bps; la pda `C4Ly47vC…` en 7) · **raydium-launchlab, 564 de 565** (la pda `WLHv2UAZ…` en 561; otra pda en 1; la wallet `5KXDF6Qn…` en 1; `1nc1nerator111…` en 1) · **meteora-dbc, 0 de 408** (fija). **Quién la retira** (`withdrawWithheldAuthority`): en stonkfun **una sola wallet para los 5.539** (`5KXDF6Qn…`); en raydium-launchlab, 123 direcciones (118 wallets, 5 pdas; la más frecuente, la wallet `7yusWuMT7X8RdUFWtrDSKHhChp9ZmrqZKcVtZTHcjYWB`, en 217); en meteora-dbc, 86 (82 wallets, 4 pdas). | `transferFee.config_authority_top`, `config_authority_class`, `withdraw_authority_class`, `withdraw_authority_top`, `top_authorities`; el reparto por bps de `5KXDF6Qn…`, contado en `census-*.jsonl` (unión). | [inferido] En Token-2022, quien tiene la `transferFeeConfigAuthority` puede cambiar la comisión (entra en vigor 2 epochs después); si es una pda, depende de la lógica del programa que la deriva, que no se ha revisado. stonkfun y raydium-launchlab comparten la misma pda (`WLHv2UAZ…`): puede que stonkfun use la infraestructura de LaunchLab, sin verificar. En stonkfun, lo cobrado va a una sola dirección: parece una comisión de la plataforma, no del creador (sin verificar). "wallet" no prueba que la controle una persona. |
| [medido] **`transferHook` en 186 mints, todos de meteora-dbc (0,67 % de ese launchpad; 0,27 % del censo).** 171 con programa y 15 con `programId: null` (extensión presente pero sin hook). Hay 12 programas distintos; el más común es ahora `Aj9cwDUycZQGoDDKYSf42Lgh887BiZosBugY7WMnK1BZ`, en 109, todos del censo del 11-dic; después, `ztGUZWChrP5STVFqHXFkgU3hbhc7fJM1sERfN6jdoor` en 29 y `ARzxmFNCjWx7XuzXMci3WyDubMkg7FMd2xxy9s7tgdrM` en 16. La authority del hook es la misma en los 171: `FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM`, **una pda**. 28 de los 29 mints con el hook `ztGU…door` acaban también en `door` (contado en `census-*.jsonl`). Por censo: 56 el 4-dic, 5 el 7-dic y 125 el 11-dic. | `per_launchpad.meteora-dbc.transferHook`; `by_date`. Ejemplos (censo del 4-dic): `28vyzKi8RqZ23SCe6oMkUNDYPJewT6cZciHR6QcXdoor` → `…_0007`, índice 0; `21SYhrSE7dG4k6YPrrpbk7QV8ipEskgspWYxvmFWorLd` → `…_0002`, índice 92; `24TytyBuU2Ngu2tdabK7HNzafp5uXoALDyaXzBuJUT1y` → `…_0004`, índice 28. | [inferido] Un hook ejecuta código arbitrario en cada transferencia y puede bloquearlas: es la extensión más peligrosa del censo. Una sola authority (una pda, gestionada por un programa) y mints con el mismo sufijo apuntan a una misma herramienta (sin verificar). Qué hacen esos 12 programas no se ha mirado. Solo descriptivo: no hay análisis de supervivencia de los hooks. |
| [medido] **`permanentDelegate`, `mintCloseAuthority` y `defaultAccountState`: 0 en los 68.613.** | `per_launchpad.*.dangerous`. | — |

## Programa del mint y extensiones, por launchpad

| Launchpad | n | Token-2022 | `metadataPointer` + `tokenMetadata` | `transferFeeConfig` | `transferHook` | Metadatos modificables (`updateAuthority`) | Decimales |
|---|---|---|---|---|---|---|---|
| pump-fun | 22.980 | **98,93 %** (246 SPL clásico) | 98,93 % | 0 | 0 | 0 | 6 |
| meteora-dbc | 27.920 | 86,72 % | 86,72 % | 1,46 % | 0,67 % | 96 | 6 (9 en 205; 8 en 17) |
| stonkfun | 6.937 | **100 %** | 100 % | **79,85 %** | 0 | **6.937 (100 %)** | 6 |
| raydium-launchlab | 7.152 | 31,85 % | 31,85 % | 7,90 % | 0 | 2.278 (todos los Token-2022) | 6 |
| letsbonk-fun | 1.646 | 0,73 % (12) | 0,73 % | 0 | 0 | 12 | 6 |
| bags-fm | 1.978 | **0 %** | 0 | 0 | 0 | 0 | 6 (1.217) · 9 (761) |
| **Total** | **68.613** | **81,87 %** | 81,87 % | 9,49 % | 0,27 % | 9.323 | |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **Existen los 68.613** (ninguna posición `null`) y **los 68.613 son cuentas `mint` inicializadas** de SPL Token o Token-2022. | `per_launchpad.*.not_exists`, `not_a_mint`. | — |
| [medido] **Mint o freeze authority activas: 19 de 68.613 (0,03 %).** Las 19 son de meteora-dbc (0,07 % de ese launchpad), todas del censo del 11-dic y todas con **mint authority** activa (freeze: 0). Son 8 authorities distintas, las 8 "wallet" (sobre la curva): una en 6 mints, otra en 5, dos en 2 y cuatro en 1. En los otros 5 launchpads: 0. | `per_launchpad.*.mint_authority_active`, `freeze_authority_active`, `mint_or_freeze_active_pct`; `by_date`; las authorities y su clase, contadas en `census-2026-12-11.jsonl` con `src/chain/ed25519.ts`. | [inferido] Los 19 son tokens del 10-dic: 17 se crearon entre las 10:57 y las 11:49Z (uno cada ~3 min) y todos murieron a las 1–3 h (`data/derived/2/tokens.jsonl`). Parece una serie lanzada en bloque, no está verificado. Se leyeron entre ~31 y ~41 h después de crearse (creados el 10-dic entre las 02:33 y las 11:49Z; censo, el 11-dic a las 19:04Z), así que no es un mint leído antes de revocar. Solo descriptivo: 19 no da para testar nada. La conclusión de antes se matiza, no cambia: mint/freeze sigue sin discriminar (0,03 %), y el riesgo de "autoridad" está sobre todo en las extensiones de arriba. |
| [medido] **El programa depende del launchpad**: pump-fun y stonkfun son prácticamente todo Token-2022; bags-fm, todo SPL clásico; letsbonk-fun, casi todo SPL clásico; raydium-launchlab y meteora-dbc, mezclados (32 % y 87 %). | `per_launchpad.*.program`. | [inferido] Como candidata a señal de P1, el programa estará muy correlacionado con el launchpad. Dentro de raydium-launchlab y meteora-dbc sí varía, y ahí puede aportar algo. |
| [medido] **Metadatos modificables** (`tokenMetadata.updateAuthority` no nula): 9.323 mints. Todos los de stonkfun, todos los Token-2022 de raydium-launchlab, 96 de meteora-dbc (que además tienen `metadataPointer.authority`) y los 12 Token-2022 de letsbonk-fun. En pump-fun: 0. | `per_launchpad.*.metadata_update_authority_set`, `metadata_pointer_authority_set`. | [inferido] Quien tenga esa autoridad puede cambiar el nombre, el símbolo y la URI del token. No es un riesgo de fondos, pero sí de suplantación. |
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
- **Qué hacen los 12 programas de `transferHook`** de meteora-dbc, qué programas derivan las pdas `WLHv2UAZ…` y `FhVo3mqL…`, y si el volumen de los tokens con comisión de transferencia es comparable con el resto.
- **Programa y extensiones como señales de P1**: se fijan al crear el token, así que no hay sesgo de tiempo inmortal. Ojo: en pump-fun, stonkfun y bags-fm el programa no varía.
