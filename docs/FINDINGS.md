# FINDINGS — hallazgos candidatos a la UI

Regla (`CLAUDE.md`): todo hallazgo pasa por aquí, con su evidencia, **antes** de llegar a la UI. Alejandro lo revisa a diario.
Etiquetas: **[medido]** = sale directamente de una respuesta guardada; **[inferido]** = interpretación, puede estar equivocada;
**por verificar** = pregunta abierta, no se publica como hecho.

---

## C1 · Corrección de método (13-dic): censura administrativa en C = descarga − 48 h

**Estado: decidida por Alejandro el 13-dic (opción ii del diagnóstico). Publicada el 13-dic en `data/findings/` (commit de datos `174d981`, `publish.ts --lotes 1,2 --write` sobre `8473b40`), con las mismas cifras que el dry-run.**

**Qué estaba mal.** Hasta el 12-dic, un token que no estaba muerto se censuraba en T = h\*, su última hora sostenida
(`src/survival/death.ts`, regla de entonces). Un token que se ha quedado en silencio pero cuya ventana de 48 h no cabe antes de la
descarga se censuraba justo antes de su muerte probable. Es censura **informativa**: salían del riesgo precisamente los que iban a
morir, y eso sube S. El efecto se concentra en la cohorte 12-11 (edad al descargar de 18 a 117 h).

**Corrección.** La condición de muerte no cambia. Todo lo que no es evento se censura en C = lastObservedHour − 48, y C depende
solo de la edad al descargar. Con C < 0 el token es `not_followed_48h` (fuera de KM, contado aparte). La regla anterior queda como
variante de sensibilidad en `km.json`.

**Evidencia: diagnóstico del 13-dic** [medido], calculado con los builders del repo (`kaplanMeier`, `buildSignals`) sobre
`data/derived/{1,2}/tokens.jsonl` en un script de scratchpad (no está en el repo). Comprobación: la variante (i) reproduce exactamente
`km.json` y las 12 p de `signals.json` publicados en `d7bb249`.

Por cohorte, "cens. T ≤ 1" son censurados con T ≤ 1 bajo la regla anterior:

| cohorte | edad al descargar (h), mín–máx | censurados (regla anterior) | cens. T ≤ 1 |
|---|---|---|---|
| 12-02 (lote 1) | 205–386 | 102 de 28.468 en KM | 0 |
| 12-04 (lote 2) | 183–230 | 61 de 10.467 | 0 |
| 12-07 (lote 2) | 110–186 | 91 de 11.992 | 0 |
| 12-11 (lote 2) | 18–117 | 5.636 de 16.586 | 4.713 |

S en 1 h / 6 h / 24 h / 7 d. (i) regla anterior, (ii) censura en C para todos (en el diagnóstico, la muerte en T = C + 1 también se
censuraba en C; la regla implementada la cuenta como evento) y (iii) regla anterior sin la cohorte 12-11. \* = menos de 30 en riesgo.

| launchpad | (i) | (ii) | (iii) |
|---|---|---|---|
| bags-fm | .233 / .082 / .039 / .020\* | .204 / .057 / .020 / .008\* | .192 / .057 / .018\* / .008\* |
| letsbonk-fun | .178 / .093 / .035 / .002\* | .172 / .089 / .033 / .001\* | .173 / .091 / .033 / .002\* |
| meteora-dbc | .260 / .040 / .022 / .0068 | .248 / .033 / .017 / .0044 | .248 / .033 / .018 / .0049 |
| pump-fun | .215 / .106 / .051 / .0051 | .196 / .090 / .039 / .0027\* | .198 / .088 / .037 / .0028 |
| raydium-launchlab | .292 / .148 / .075 / .0104 | .279 / .137 / .066 / .0072\* | .261 / .116 / .055 / .0083 |
| stonkfun | .343 / .203 / .113 / .013 | .338 / .197 / .107 / .0106 | .333 / .198 / .106 / .012 |

[inferido] (ii) y (iii) coinciden y quedan por debajo de (i). El sesgo de la regla anterior es de +1 a +3 pp a 1 h; a 24 h, bags-fm
pasa de .020 a .039 (el doble) y pump-fun de .039 a .051.

**Señales con (ii):** los 12 estados no cambian (7 se mantienen y 5 se descartan). vol_h0_high@bags-fm pasa de p = 0,028 a 0,092 y
sigue descartada. vol_h0_high@pump-fun: ΔS pasa de 0,027 a 0,019, con IC [0,007; 0,032] (se mantiene).

**naive (lote 2, meteora-dbc):** con la regla anterior, "Dead by our rule" contaba solo eventos (13.702 de 16.086), y los 2.384
"vivos por la regla" eran censurados (2.330 de la cohorte 12-11; 1.857 de ellos censurados en T = 0). Con la corrección, los no
seguidos 48 h salen de la matriz y "vivo por la regla" es "sigue en riesgo en C".

---

## F1 · Comisiones de transferencia y otros poderes de Token-2022 en los tokens de launchpads (censo on-chain, 2026-12-04, 2026-12-07 y 2026-12-11)

**Estado: revisado (parcial: máximo de la comisión por verificar).** Revisión de Alejandro, 7-dic. **Cifras actualizadas el 12-dic con el
censo del 11-dic (68.613 mints; antes, 51.700): pendiente de revisión.** **Es un dato descriptivo del estado
on-chain, no una señal testeada**: no dice nada de supervivencia ni se ha probado como predictor (las señales de P1 están en
`docs/signals-plan.md`).

Fuente: `data/raw/rpc/census-union.summary.json` (`scripts/rpc/census-analyze.ts`, 0 llamadas; regenerado el 12-dic, idéntico al del
11-dic salvo `generated_at`). Es la unión de `census-2026-12-04.jsonl` (39.708 mints, leídos el 4-dic entre 19:27 y 19:28Z),
`census-2026-12-07.jsonl` (11.992 mints, leídos el 7-dic entre 20:41:02 y 20:41:29Z) y `census-2026-12-11.jsonl` (16.913 mints, leídos el
11-dic entre 19:04:16 y 19:04:50Z), sin repetidos ni conflictos: 68.613 mints de las capturas 1 a 4 (piloto incluido), slots
477.491.024–480.313.075.
Cada mint se lee una vez, en su primer censo: es una foto, no dice cuándo ni cuánto se ha cobrado. `maximumFee` sale exacto de los raw.
La clase pda/wallet se calcula con `src/chain/ed25519.ts` (la misma comprobación que `PublicKey.isOnCurve`): **pda** = fuera de la curva
ed25519; **wallet** = sobre la curva. Contraste con CoinGecko: `data/raw/rpc/fee-vs-cg.json` (`scripts/rpc/fee-vs-cg.ts`, 0 llamadas).

### Qué se ha medido

| Cifra | Etiqueta | Evidencia |
|---|---|---|
| Mints con `transferFeeConfig` y comisión > 0 bps: **stonkfun 5.539 de 6.937 (79,8 %)** · **raydium-launchlab 346 de 7.152 (4,8 %)** · **meteora-dbc 408 de 27.920 (1,5 %)** · pump-fun, letsbonk-fun y bags-fm: **0**. Total: **6.293 de 68.613 (9,2 %)**. Por censo: el 4-dic, 3.934 · 295 · 252; el 7-dic, 936 · 14 · 19; el 11-dic, 669 · 37 · 137. | [medido] | `per_launchpad.*.transferFee.bps_gt_0`; `by_date`. |
| raydium-launchlab tiene además 219 mints con la extensión y 0 bps. | [medido] | `raydium-launchlab.transferFee.bps_newer["0"]`. |
| Comisión configurada (100 bps = 1 %): stonkfun **100 bps en 5.124** y **300 bps en 415** · raydium-launchlab de 50 a 500 bps (la más común, 200 bps, en 155) · meteora-dbc de 50 a 700 bps (la más común, 175 bps, en 218). En ningún mint difieren la comisión vigente y la anterior, ni en bps ni en `maximumFee`. | [medido] | `transferFee.bps_newer`, `older_ne_newer`, `maximum_fee_older_ne_newer`. |
| **Tope por transferencia** (`maximumFee`, en unidades mínimas del token): meteora-dbc, el máximo de u64 en los 408 · stonkfun, 10¹⁵ en los 5.539 · raydium-launchlab, el máximo de u64 en 205, 10¹⁵ en 122 y entre 10¹² y 2,25·10¹³ en 19. | [medido] | `transferFee.maximum_fee_newer_exact_bps_gt_0`. |
| **Autoridad que podría cambiar la comisión** (`transferFeeConfigAuthority`): stonkfun, en los 5.539 mints: la **pda** `WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh` en 5.429, la **wallet** `5KXDF6QnqhBj72hDtJNkkpFaQVUfbFXNybMsp3DiK6tD` en 103 (91 a 100 bps y 12 a 300 bps) y la **pda** `C4Ly47vCPNNyG24uMcAHhAWGCDyh7sAJAmKgRpj87Xfe` en 7 · raydium-launchlab, en 564 de 565: la **pda** `WLHv2UAZ…` en 561, otra pda en 1, la wallet `5KXDF6Qn…` en 1 y la dirección `1nc1nerator11111111111111111111111111111111` en 1 · meteora-dbc, en **0 de 408** (comisión fija). | [medido] | `transferFee.config_authority_top`, `config_authority_x_bps`, `config_authority_class`, `top_authorities`. |
| **Autoridad que puede retirar lo cobrado** (`withdrawWithheldAuthority`): stonkfun, **la misma wallet en los 5.539** (`5KXDF6Qn…`) · raydium-launchlab, 123 direcciones (118 wallets y 5 pdas; la más frecuente, la wallet `7yusWuMT7X8RdUFWtrDSKHhChp9ZmrqZKcVtZTHcjYWB`, en 217; `WLHv2UAZ…` también aparece aquí) · meteora-dbc, 86 direcciones (82 wallets y 4 pdas). | [medido] | `withdraw_authority_class`, `top_authorities`. |
| **`transferHook` en 186 mints, todos de meteora-dbc (0,67 %)**: 171 con programa (12 programas distintos; el más común, `Aj9cwDUycZQGoDDKYSf42Lgh887BiZosBugY7WMnK1BZ`, en 109, todos del censo del 11-dic) y la misma authority del hook, `FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM`, **que es una pda**; los otros 15 tienen la extensión sin programa ni authority. Por censo: 56 · 5 · 125. En el resto de launchpads: 0. Solo descriptivo (sin análisis de supervivencia). | [medido] | `meteora-dbc.transferHook` (`programs`, `authority_class`); `by_date`. |
| `permanentDelegate`, `mintCloseAuthority` y `defaultAccountState`: 0 de 68.613. **Mint o freeze authority activas: 19 de 68.613 (0,03 %)**, todas de meteora-dbc (0,07 %), todas del censo del 11-dic y todas mint authority (freeze: 0), con 8 authorities distintas, las 8 "wallet". | [medido] | `ALL.dangerous`, `mint_authority_active`, `freeze_authority_active`, `mint_or_freeze_active_pct`; authorities en `census-2026-12-11.jsonl`. |
| [inferido] Los 19 con mint authority son tokens creados el 10-dic, 17 de ellos entre las 10:57 y las 11:49Z (uno cada ~3 min), y todos murieron a las 1–3 h: parece una serie lanzada en bloque, sin verificar. Se leyeron ~31–41 h después de crearse, así que no es una lectura anterior a la revocación. Solo descriptivo. | [inferido] | `data/derived/2/tokens.jsonl` (`pool_created_at`, `status`, `T`). |
| El token info de CoinGecko no tiene ningún campo de comisiones, extensiones de Token-2022 ni hooks; de autoridades, solo `mint_authority` y `freeze_authority`. | [medido] | Claves de `data.attributes` en los 120 raw `data/raw/spike/f/*_info.json` (índice `index-f-2026-12-03T18-09-32-299Z.json`). |
| **Muestra f (120 tokens, 20 por launchpad) cruzada con el censo:** 13 tienen comisión > 0 (stonkfun 12, raydium-launchlab 1) y ninguno `transferHook`. **`is_honeypot` es `"unknown"` en los 120**, con y sin comisión, y **`gt_verified` es `false` en los 120**. Mediana de `gt_score`: stonkfun con comisión 12,47 (n = 12) frente a sin comisión 22,60 (**n = 8, < 10**); raydium-launchlab con comisión 37,66 (**n = 1, < 10**) frente a sin comisión 21,82 (n = 19); los otros 4 launchpads, todos sin comisión (n = 20 cada uno): 21,82–35,06. | [medido] | `fee-vs-cg.json` → `by_launchpad`, `all`, `rows`. |

### Lectura (no es una acusación)

- [inferido] La comisión de transferencia es una función estándar de Token-2022 y que exista no implica mala fe. En raydium-launchlab es una
  opción del propio launchpad: según la doc de Raydium (https://docs.raydium.io/algorithms/token-2022-transfer-fees, leída el 2026-12-07),
  LaunchLab tiene un punto de entrada `InitializeWithToken2022` que "creates a Token-2022 base mint and optionally attaches a
  `TransferFeeConfig`". Lo que muestra el dato es que **en stonkfun casi todos los tokens cobran un 1 % o un 3 % por transferencia**,
  que lo cobrado va a una sola dirección y que **existe una autoridad que podría cambiar la comisión**: en 5.436 mints es una pda, que
  depende de la lógica de un programa que no hemos revisado, y en 103 es una dirección sobre la curva. Nada de eso se ve mirando solo mint
  y freeze authority, que están revocadas en todos salvo 19 (0,03 %).
- [inferido] **Qué significa "pda" y "wallet".** Una pda está fuera de la curva ed25519: no tiene clave privada y solo puede firmar por
  ella el programa que la deriva. Una "wallet" está sobre la curva: *puede* ser la clave de una persona, pero también una cuenta creada en
  una dirección de par de claves (por ejemplo, una multisig de SPL Token). **"wallet" no prueba que la controle una persona.**
- [inferido] **¿stonkfun sobre LaunchLab?** La misma pda, `WLHv2UAZ…`, es la autoridad de la comisión en casi todos los tokens de
  raydium-launchlab y de stonkfun. Apunta a que stonkfun usa la infraestructura de LaunchLab; no se ha mirado qué programa deriva esa pda.
- [inferido] En stonkfun todo lo cobrado va a una sola dirección, `5KXDF6Qn…`, que además es la autoridad de la comisión en 103 tokens.
  Hace pensar en una comisión de la plataforma, no del creador de cada token. No está verificado y no se debe presentar como hecho.
- [inferido] La authority de los 171 hooks con programa es una pda: la gestiona un programa, no una clave. No se ha mirado qué hacen esos
  12 programas.
- [inferido] Un tope de 10¹⁵ unidades con 6 decimales son 10⁹ tokens, y el máximo de u64 es mayor todavía: en la práctica ninguno de
  los dos limita. No se ha comparado con el supply de cada token.
- [inferido] `1nc1nerator11111111111111111111111111111111` (1 mint de raydium-launchlab) sería la dirección "incinerador" de Solana:
  en la práctica, una autoridad revocada. Fuente: `solana_program::incinerator::ID`, de memoria, sin comprobar en la cadena. La
  comprobación de curva la clasifica como "wallet".
- [inferido] **`is_honeypot` no se evalúa (`"unknown"`) en ninguno de los 120 tokens de la muestra, de ningún launchpad, y `gt_verified`
  es `false` en todos.** Para esta población, el token info de CoinGecko solo informa de mint y freeze authority (revocadas en el 100 %
  según la cadena; CoinGecko las da como `"no"` en 79 y `null` en 41); las comisiones y los hooks solo se ven leyendo la cadena (9,2 % de
  los 68.613 mints del censo con comisión > 0). De `gt_score` no se saca ninguna conclusión: los grupos comparables de stonkfun y de raydium-launchlab tienen
  n < 10, y en el total los tokens con comisión son casi todos de stonkfun, así que la comparación mezclaría launchpads.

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
4. Qué hacen los 9 programas de `transferHook` de meteora-dbc, y qué programas derivan las pdas `WLHv2UAZ…` y `FhVo3mqL…`.
5. Si alguna autoridad ha cambiado ya alguna comisión. Hoy la vigente es igual a la anterior en todos; haría falta volver a leer los
   mismos mints más adelante.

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

### Lotes 1 y 2 de la descarga final (11 y 12-dic): calidad de `reserve_in_usd` (añadido el 12-dic, pendiente de revisión)

Fuente: `data/derived/{1,2}/tokens.jsonl` (`reserve`, del `pools/multi` de la misma pasada que el OHLCV) y los raw de
`data/raw/pipeline/graduation/`. 0 llamadas. **No se ha borrado ni corregido ningún valor**: las matrices de `naive.json` los usan tal
como vienen de CoinGecko.

| Cifra | Etiqueta | Evidencia |
|---|---|---|
| **Reservas imposibles.** Lote 1: el destino de meteora-dbc del token `AL4TFAJQ1hYwT6GkvEesEVujsva2xgMd4yLLWQNibqoV`, pool `BebSSzHSx49n1KDvVWKFtVAStXEVK1AD15twyhjbDCX5` (`UՏDΤ / USDC`, meteora-damm-v2), tiene `reserve_in_usd` = **$26.814.112.304** mientras su `fdv_usd` es $0,41 y su `volume_usd.h24` es 0. Lote 2: el destino del token `Es9u3HmpJ9wYShXV3d6511oRpBVNaTfkwGR62o4yNYB`, pool `Fx11DnJC5gMyo9fgbSc2HcXnM8EzdfsCUdLhS3PFXvpH` (`ՍՏⅮТ / USDC`, meteora-damm-v2), **$508.556.371**, con `fdv_usd` $3,71 y volumen 24 h 0. Los dos tokens están muertos por la regla (T = 29 y T = 2). | [medido] | `pipeline/graduation/2026-12-11T14-40-51-738Z_6411_…pools_multi…json`, `data[13]`; `pipeline/graduation/2026-12-12T11-13-03-833Z_39128_…pools_multi…json`, `data[24]` (rutas relativas a `data/raw/`). |
| **No son los únicos**: 13 tokens de los dos lotes tienen alguna reserva > $10 millones (curva o destino): lote 1, 5 (meteora-dbc 2, stonkfun 2, raydium-launchlab 1); lote 2, 8 (meteora-dbc 5, incluidos los dos de ~$508 millones; letsbonk-fun 2; raydium-launchlab 1). 12 están muertos por la regla; el otro (`61mL8KV6fTx8r5wvSU4SdCNY1FJHTjDwxMb1gSG9bkYi`, meteora-dbc, curva con $508.100.072) está censurado y activo ahora. | [medido] | `tokens.jsonl` → `reserve.curve_usd`, `reserve.destination_usd`, `status`. |
| **El destino de meteora-dbc es polvo.** Lote 1: 10.216 de los 11.642 tokens de meteora-dbc en la KM están graduados, y la reserva de su destino tiene **mediana $0,71** (p25 $0,04, p75 $1,19); 6.494 tienen < $1 y 10.168 < $100. Lote 2: 13.558 graduados, mediana **$0,45** (p25 $0,02, p75 $0,93); 10.631 < $1 y 13.418 < $100. En los dos lotes, ninguno tiene la reserva del destino a $0. | [medido] | `tokens.jsonl` (meteora-dbc, muertos o censurados, con `destination` y `reserve.destination_usd`). |
| **Consecuencia en la matriz**: con la reserva "curva + destino" y el umbral > $0, meteora-dbc sale "vivo por reserva" en **11.641 de 11.641** (lote 1) y **16.085 de 16.086** (lote 2); solo con la curva, 1.848 y 3.026. **Con la censura del 13-dic** (publicado en `174d981`): 11.641 de 11.641 y **13.845 de 13.846**; solo con la curva, 1.848 y 2.494; con curva + destino ≥ $100, 1.631 y 2.138. | [medido] | `naive.json` (dry-run de `publish.ts` del 12-dic; las del 13-dic, `data/findings/naive.json` de `174d981`), conjuntos "curve + destination reserve" y "curve reserve". |
| **La nota de la web, por regla (13-dic, `80a243e`)**: sale para cada launchpad del conjunto "curve + destination" donde "vivo por reserva" con > $0 supera al de ≥ $100 en más de n/2. Salen **meteora-dbc y bags-fm en los dos lotes**, y ningún otro. bags-fm: con curva + destino > $0, **739 de 739** (lote 1) y **966 de 966** (lote 2); solo con la curva, 354 y 370; con ≥ $100, 351 y 365, así que **388 y 601** tokens tienen algo de reserva pero menos de $100. El siguiente launchpad está lejos del corte: pump-fun, 1.214 de 9.548 (lote 1) y 1.551 de 11.017 (lote 2). | [medido] | `data/findings/naive.json` (sin cambios de cifras en `db9608b`), conjuntos "curve + destination reserve" y "curve reserve", columna `rule`. |

- [inferido] En meteora-dbc, el umbral > $0 con el destino no distingue nada: cualquier destino con polvo cuenta como vivo. El umbral
  ≥ $100 es el que dice algo. No hay que publicar la fila "> $0, curva + destino" de meteora-dbc sin esta nota.
- **Qué está medido y qué no:** que la reserva del destino es polvo en dólares (mediana < $1) está medido **solo en meteora-dbc**. En
  bags-fm solo sabemos, por las cifras de la matriz, que la mayoría tiene reserva (curva + destino) entre > $0 y < $100; no se ha medido
  de dónde sale ni su distribución. Por eso la nota de la web solo dice lo que dan las cifras ("some reserve but less than $100") y ya no
  afirma, para ningún launchpad, que sea el destino de un token graduado.
- [inferido] Los dos pools con reservas imposibles tienen nombres que imitan "USDT" con caracteres de otros alfabetos y están emparejados
  con USDC. Una reserva de miles de millones con un fdv de menos de $4 es incoherente dentro de la misma respuesta. No sabemos cómo calcula
  CoinGecko ese `reserve_in_usd`: la causa está sin verificar.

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

**Nota de origen (13-dic): parte de la muestra forzada viene de solana-rug-radar.** Los 17 tokens del conjunto A de `spike.md` § c salen
de la grabación demo pública de solana-rug-radar, el proyecto anterior del autor (MIT; `samples/demo-20260926.jsonl.gz`). **Los 17 están
entre los 102 de la muestra forzada**: 12 en el grupo A (pools extra asegurados) y 5 en el B. Los 2 tokens de los 104 de `htm-sample.json`
que no se comparan se quitaron por estar ya en los 300 aleatorios. **Las cifras de arriba los incluyen**: 9 de los 33 que `tokens/multi`
no lista, 3 de los 10 pools de `pumpswap` (los 3 de la muestra forzada que vienen de la grabación) y, por tanto, 12 de los 43 con
volumen fuera de curva y destino. **"Un solo pool por token" se cumple también en los 300 aleatorios** (402 de 402 lo cumplen). No se ha
recalculado nada. Recuento: cruce de los mints de la grabación con `htm-sample.json`, `htm-report.json` → `discrepancies[]` y
`o-by-launchpad.json` → `tokens_multi_top_pool.neither_curve_nor_destination[]` (los dos últimos, en git hasta `df2769f`).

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
