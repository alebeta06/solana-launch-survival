# FINDINGS — hallazgos candidatos a la UI

Regla (`CLAUDE.md`): todo hallazgo pasa por aquí, con su evidencia, **antes** de llegar a la UI. Alejandro lo revisa a diario.
Etiquetas: **[medido]** = sale directamente de una respuesta guardada; **[inferido]** = interpretación, puede estar equivocada;
**por verificar** = pregunta abierta, no se publica como hecho.

---

## F1 · Comisiones de transferencia de Token-2022 en los tokens de launchpads (censo on-chain, 2026-12-04)

**Estado: pendiente de revisión.** Fuente: `docs/chain.md` (§ Extensiones peligrosas de Token-2022) y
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
  Que exista no implica mala fe. Lo que el dato muestra es que **en stonkfun casi todos los tokens cobran un 1–3 % por transferencia**,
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

   **Falta confirmar el valor de `MAX_FEE_BASIS_POINTS`.** Previsiblemente es 10.000 bps (100 %), pero no aparece en los fragmentos consultados.
   Si es 10.000, la autoridad podría poner una comisión de hasta el 100 % y quitar el tope de `maximum_fee`.
2. **Cuándo se aplica un cambio.** Según el mismo código, la nueva comisión queda programada para **2 epochs después** del epoch en
   que se cambia (`epoch.saturating_add(2)`; comentario del código: "set two epochs ahead to avoid rug pulls at the end of an epoch").
   Hasta entonces sigue vigente la anterior (`get_epoch_fee`). [inferido] Con epochs de mainnet de ~2–3 días, serían unos 4–6 días de
   aviso. La duración del epoch no se ha medido.
3. Si el volumen que publica CoinGecko de estos tokens incluye la comisión retenida o no. Afecta a la comparación de volumen con los
   tokens sin comisión, y por tanto a la regla de "vivo".
4. Qué hacen los 9 programas de `transferHook` de meteora-dbc.
5. Si alguna autoridad ha cambiado ya la comisión de algún token (hoy, vigente = anterior en todos). Haría falta otra lectura del censo.
