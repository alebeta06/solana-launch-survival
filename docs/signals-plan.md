# Plan de señales (P1 y P2) — para revisar

Plan sin código ni llamadas (6-dic). Etiquetas: [medido] (sale de un fichero) / [inferido] (estimación) / **decisión** (la toma Alejandro).
Funciones ya escritas: `src/survival/signals.ts` (precisión, recall, n, KM por grupo, log-rank, umbral de Bonferroni), `landmark.ts`,
`logrank.ts`. Salida: `data/findings/signals.json` con el esquema `SignalsFile` de `web/lib/schemas.ts`.

## Decisiones (Alejandro, 6-dic) — prevalecen sobre el resto del documento

1. **P2:** la entrada de `signals.json` es a **7 d**; 14 d va como dato descriptivo en un campo opcional del esquema (`secondary_horizon`).
2. **Las descartadas de antemano** (mint/freeze, honeypot, holders, `gt_score`/holders/holding del desarrollador por fuga, `transferHook`
   por n, y S3) van en la metodología con su motivo y su dato, y **NO cuentan en m**. Se guardan en `signals.json` → `excluded_before_testing`,
   para que la web las lea de un fichero generado.
3. **S3 (`socials`) fuera por fuga:** un token que sobrevive tiende a AÑADIR redes después (causalidad inversa). **m = 14, umbral =
   0,05 / 14 ≈ 0,00357.**
4. **pump-fun:** se publica el log-rank, marcado "supone independencia", y además un **IC bootstrap por página de la diferencia de S
   (con − sin señal) en el horizonte**, al nivel ajustado 1 − 0,05/14. **Se mantiene si ese IC excluye 0.** B = 4.000 (≥ 4.000) y semilla fija.
5. **Q1:** la mediana de la hora 0 se calcula sobre los **vivos en el landmark** de cada launchpad (no sobre todos).
6. Los mints sin censo quedan como **"sin dato"** (señal nula, fuera de ese par), nunca como "no".

### Decisiones del 6-dic (2.ª revisión), tras la prueba run/test — prevalecen sobre lo anterior

7. **Bootstrap de pump-fun:** la decisión (IC que excluye 0) usa la **S de KM de cada grupo sin el mínimo de 30 en riesgo**. El par
   ya exige ≥ 30 tokens por grupo; con el mínimo, un grupo en el que mueren casi todos saldría "sin dato" y una señal fuerte nunca
   podría mantenerse. La S publicada (`km.with` / `km.without`) sigue con la regla de "sin dato".
8. **Pesos de pump-fun:** filas sin peso (en `km.json` y en las señales) **mientras las fracciones de muestreo de todas las capturas
   del lote difieran ≤ 10 % relativo** ((máx − mín) / mín). Si alguna difiere más, `derive.ts` y `derive-signals.ts` **fallan** con
   un mensaje claro; entonces se pondera en los dos (nunca en silencio).
9. **Pares no testables** (< 30 por grupo): **sin p ni χ²** (`logrank` con `chi2` y `p` a null), `passes_bonferroni` null y el motivo.
10. **Q2 `graduated_1h` fuera, ANTES de ver los datos reales**: redundante con Q1 (graduarse en la primera hora exige volumen). Va a
    `excluded_before_testing` con el solapamiento medido en run/test como dato. **m = 12, umbral = 0,05 / 12 ≈ 0,00417.**

### Corrección de método (Alejandro, 12-dic): cómo se presenta el efecto, sin cambiar ninguna decisión de test

11. **La precisión y el recall excluían a los censurados antes del horizonte** (casos completos). Con censura fuerte eso sesga la
    precisión hacia abajo: es el mismo error "ingenuo" que el estudio critica. Desde el 12-dic las columnas principales de la tabla de
    señales son **S_con y S_sin** (KM de cada grupo en su horizonte, con la regla de 30 en riesgo: si no llega, "fewer than 30 at risk (k)",
    con `km_at_risk`) y **el sentido del efecto** (signo de −(O − E) del grupo "con" en el log-rank; en pump-fun, signo de `diff_S` del
    bootstrap por páginas). Precisión y recall quedan como columnas secundarias, con la etiqueta "complete cases, k censored excluded"
    (`excluded_censored`). **No cambia nada del test:** m = 12, el umbral, el log-rank, el bootstrap y el estado kept/discarded de cada par
    son los mismos.
11. **`chain.json` incluye los mints del piloto.** Su población es el censo on-chain (no la de KM): la web lo dice y muestra su n
    aparte del n de KM.

### Corrección de método (Alejandro, 13-dic): censura administrativa, sin cambiar ningún estado

12. **La censura pasa de la última hora sostenida (h\*) a C = descarga − 48 h** (`CLAUDE.md`, regla vigente; evidencia en
    `docs/FINDINGS.md` § C1). Los tokens con menos de 48 h observadas que no están muertos (`not_followed_48h`) salen de KM y de los
    tests. **Los 12 estados no cambian** (diagnóstico del 13-dic: los mismos 7 se mantienen y 5 se descartan); sí cambian n, las p y
    ΔS. m = 12, el umbral, el log-rank y el bootstrap son los mismos.

### Horizonte descriptivo de P2 a 24 h (Alejandro, 13-dic): sin cambiar ningún test

13. **Se añade a cada par de P2 un horizonte DESCRIPTIVO a 24 h desde el landmark** (25 h desde la creación; `early_horizon` en
    `signals.json`): S con y S sin, con la regla de 30 en riesgo y `km_at_risk`. Motivo: a 7 d, S queda retenido (< 30 en riesgo) en
    casi todos los pares [medido: 10 de los 12 valores de S, 6 pares × con/sin, en `data/findings/signals.json` de `174d981`].
    **No es un test:** no tiene p, no cuenta en m y no cambia ningún estado. **Ningún test cambia:** m = 12, el umbral, el horizonte
    de 7 d, el log-rank, el bootstrap y los 12 estados son los mismos. En la web va en su propia columna, solo en la tabla de P2.

## 1. Las dos preguntas

- **P1 — ¿sobrevive a la primera hora?** Desenlace: T > 1 (con la convención de final de hora, muerto en T ≤ 1 = ninguna hora sostenida
  después de la hora 0). Población: todos los tokens en KM del lote (`dead` o `censored`), por launchpad. **Solo se puede usar lo que
  se sabe al crear el token.**
- **P2 — entre los vivos a +1 h, ¿llega a 7 d y a 14 d?** Landmark L = 1 h (`landmark(rows, 1)`): entran los tokens con T > 1 y el
  tiempo se cuenta desde L (7 d → 167 h y 14 d → 335 h después del landmark). **Solo se pueden usar datos hasta +1 h**, es decir, la
  hora 0 de la serie (la vela de creación).
- Regla de vida: la principal (X = $10). La variante X = $100 se publica como sensibilidad descriptiva, sin test (no cuenta en m).

## 2. Señales candidatas

Fuentes en disco: el censo on-chain de las capturas 1 y 2 (`data/raw/rpc/census-2026-12-04.jsonl`, 39.708 mints), el launchpad y la
serie horaria (`series.jsonl`), y el `pools/multi` del bloque (`completed_at`).

### P1 (en la creación)

| id | Definición exacta | Fuente | Llamadas | Población | Por launchpad (testable si ≥ 30 en cada grupo) |
|---|---|---|---|---|---|
| **S1 `token2022`** | El mint pertenece al programa Token-2022 (no a SPL Token clásico). | Censo (`getMultipleAccounts`, owner del mint). Capturas 1 y 2 en disco; capturas 3 y 4: hay que pedirlas. | 0 para las capturas 1 y 2 · ~380 `getMultipleAccounts` (100 mints por llamada) para los ~37.700 mints de las capturas 3 y 4 [inferido], scope `rpc`/`contrast` (3.000; gastadas 398) | Toda la población | [medido, censo] Token-2022: pump-fun 99,2 % · stonkfun 100 % · meteora-dbc 87,9 % · raydium-launchlab 35,3 % · letsbonk-fun 0,45 % · bags-fm 0 %. **Testable en meteora-dbc, raydium-launchlab y pump-fun** (0,8 % de ~12.000 ≈ 100 [inferido]); constante o casi en los otros 3. |
| **S2 `transfer_fee`** | El mint tiene la extensión `transferFeeConfig` con comisión > 0 bps. | Censo, el mismo que S1 | Las mismas que S1 (es la misma llamada) | Toda la población | [medido] stonkfun 81,5 % · raydium-launchlab 6,8 % · meteora-dbc 1,6 % · 0 en los demás. **Testable en stonkfun, raydium-launchlab y meteora-dbc.** |
| **S3 `socials`** | El token info lista al menos uno de `websites`, `twitter_handle` o `telegram_handle`. | `tokens/{mint}/info` (muestra de token info) | ≤ 5.500 en total, 1 por token, scope `pipeline`/`tokeninfo` (6.000; gastadas 30). Ya está en el presupuesto. | **Solo la muestra** estratificada (~900 por launchpad [inferido]) | Las 6 launchpads. [medido, 30 tokens de la prueba] twitter 22 de 30, websites 12. |

### P2 (landmark +1 h)

| id | Definición exacta | Fuente | Llamadas | Población |
|---|---|---|---|---|
| **Q1 `vol_h0_high`** | Volumen de la hora 0 (curva + destino + pools extra, el mismo de `series.ts`) **>** la mediana de la hora 0 de ese launchpad. La mediana se calcula sobre el conjunto landmark del launchpad y sin mirar el desenlace. | `series.jsonl`, `volumes[0]` | 0 | Toda la población del landmark, las 6 launchpads |
| **Q2 `graduated_1h`** | `completed_at` < h0 + 1 h (graduado antes del final de la hora 0). | `pools/multi` del bloque (`launchpad_details.completed_at`) | 0 | Toda la población del landmark. **Testable donde haya ≥ 30 graduados en 1 h**: se fija ya **meteora-dbc y bags-fm** [inferido: tasas de graduación de 88,5 % y 55 %]; en el resto (≤ 2,5 %) no llega a 30. |

### Lo que NO entra, y por qué (se publica en la metodología, sin test)

| Candidata | Por qué fuera |
|---|---|
| mint / freeze authority | [medido] 0 activas en 39.708 mints: no varía (descartada con su dato, `docs/chain.md`). |
| `is_honeypot` | [medido] siempre `"unknown"` (spike.md § f). |
| Concentración de holders en la creación | CoinGecko no la da hacia atrás (spike.md § d). |
| `gt_score`, `holders`, `developer_holding_percentage` | **Fuga**: el token info se pide en la descarga, días después de crear el token, y estos campos dependen de lo que ha pasado desde entonces (transacciones y holders). |
| `transferHook` | [medido] 56 mints, todos en meteora-dbc (0,36 %): no llega a 30 por grupo en una cohorte. |
| `description` / `categories` | Redundantes con S3; añadirían comparaciones sin otra pregunta. |
| Hora o día de creación | Sin hipótesis previa: el corte sería arbitrario (riesgo de buscar el corte que salga). |
| Pool extra en la primera hora | [medido] `o` = 0–0,36 pools por token, y casi ninguno en la hora 0: no llega a 30. |
| Señales de P1 repetidas en P2 | Doblarían m sin una pregunta nueva. |

> **7-dic:** con la unión de los censos (51.700 mints), mint/freeze activas = 0 y transferHook = 61 (0,30 %); las conclusiones de
> descarte no cambian. (Fuente: `data/raw/rpc/census-union.summary.json`. Las líneas de arriba se dejan como se fijaron antes de ver los datos.)

> **12-dic:** con la unión de los tres censos (68.613 mints, incluido el del 11-dic): **mint/freeze activas = 19 (0,03 %)**, todas de
> meteora-dbc y todas con mint authority (freeze: 0), todas del censo del 11-dic; **transferHook = 186 (0,27 % del censo; 0,67 % de
> meteora-dbc)**, 109 de ellos con un programa nuevo (`Aj9c…`). Con 186, transferHook ya pasaría de 30 por grupo en meteora-dbc, pero se
> descartó el 6-dic con los datos de entonces y **sigue fuera de los tests** (decisión del 12-dic: solo descriptivo, sin análisis de
> supervivencia; m = 12 sin cambios). Mint/freeze sigue sin variación útil para un test (19 de 68.613). Fuente:
> `data/raw/rpc/census-union.summary.json`; detalle en `docs/chain.md` y `docs/FINDINGS.md` F1.

## 3. Comparaciones y Bonferroni

- **Unidad de test = (señal, launchpad):** un log-rank por par. Los launchpads no se agregan nunca (`CLAUDE.md`), y el esquema de la
  web no tiene un campo de launchpad, así que cada par es una entrada de `signals.json` (id `S2@stonkfun`, por ejemplo).
- **P2:** el log-rank compara la curva entera del landmark, así que es **un solo test para 7 d y 14 d**. La precisión y el recall se
  dan en los dos horizontes. **Decisión:** el esquema actual tiene un `horizon_h` por entrada y cuenta `signals_tested` = número de
  entradas. Si P2 lleva una entrada por horizonte, m sube de 20 a 28 sin ningún test nuevo. Propongo publicar P2 con el horizonte de
  **7 d** en la entrada y el de 14 d como dato descriptivo. Eso exige ampliar el esquema (un campo opcional `secondary_horizon`).
  [inferido] 14 d saldrá casi siempre "no data": solo lo alcanzan los tokens de la captura 1 creados antes del ~11-26, y en el landmark
  quedan el 14–34 %.

| Señal | Pares (señal, launchpad) |
|---|---|
| S1 `token2022` | 3 (meteora-dbc, raydium-launchlab, pump-fun) |
| S2 `transfer_fee` | 3 (stonkfun, raydium-launchlab, meteora-dbc) |
| S3 `socials` | 6 |
| Q1 `vol_h0_high` | 6 |
| Q2 `graduated_1h` | 2 (meteora-dbc, bags-fm) |
| **Total m** | **20** |

- **Umbral de Bonferroni: α / m = 0,05 / 20 = 0,0025.**
- La lista de pares se fija **antes** de calcular nada. Un par que al final no llegue a 30 por grupo se publica como "no testable" con
  su n y **sigue contando en m** (es conservador).
- **Decisión:** el esquema obliga a que `signals_tested` sea igual al número de entradas publicadas, descartadas incluidas. Si las 3
  descartadas sin test (mint/freeze, honeypot y holders) van en `signals.json`, m = 23 y el umbral queda en 0,00217. Propongo dejarlas
  en la metodología: no son tests, no tienen varianza ni dato.
- El contraste entre launchpads (log-rank de k grupos, en `km.json`) es la pregunta principal y no entra en esta familia.
- **Máximo propuesto: 20 comparaciones.** Si hay que recortar más, primero quitaría **S3** (−6 → m = 14, umbral 0,0036): tiene riesgo
  de fuga (§ 4) y solo cubre una muestra. Después quitaría S1 en pump-fun (−1): son ~100 tokens frente a ~12.000.

## 4. Cómo se evita la fuga

- **P1, nada posterior a la creación:**
  - S1 y S2 vienen de extensiones de Token-2022 que se fijan al inicializar el mint, y no se pueden añadir después.
  - Las bps de la comisión sí pueden cambiar. [medido] En el censo, la comisión vigente no difiere de la anterior en ningún mint (`older_ne_newer` = 0), así que la foto del 4-dic coincide con la creación. Se vuelve a comprobar en las capturas 3 y 4.
  - **S3 tiene riesgo de fuga:** es una foto del token info en la descarga, y alguien puede añadir redes sociales después. No hay fecha
    por campo, así que no se puede comprobar. Si se mantiene, se publica como "redes sociales listadas en la descarga" y no como "en
    la creación". **Decisión: mantener S3 con esa etiqueta, o quitarla.**
- **P2, nada posterior a +1 h:**
  - las funciones de P2 reciben solo `volumes[0]` y `completed_at`;
  - el umbral de Q1 (la mediana) no usa el desenlace;
  - los datos de `pools/multi` posteriores a la creación (reserva, volumen 24 h) no se usan como señal.
- **Tests:**
  - cambiar cualquier dato posterior a la hora 0 (velas desde h = 1, reserva, token info para P2) no cambia ninguna señal de P2;
  - cambiar el desenlace no cambia el umbral de Q1.
- **Definiciones congeladas:** este documento, una vez aprobado, es el registro previo. Cualquier cambio posterior se anota con su fecha
  y su motivo, y se publica.

## 5. Cómo se reporta

Para cada par (señal, launchpad), una entrada de `signals.json` (`SignalsFile`):

- `precision` = P(sobrevive | señal) y `recall` = P(señal | sobrevive), sobre los desenlaces conocidos. Los censurados antes del
  horizonte se excluyen de precisión y recall y se cuentan (`excluded_censored`); KM y log-rank sí los usan.
- `n`, `n_positive` (con la señal), la tasa base y el **periodo** (`pool_created_at` mínimo y máximo de los tokens).
- KM con y sin la señal en el horizonte ("no data" con < 30 en riesgo).
- **Log-rank**: χ², gl y p; `passes_bonferroni` = p < α/m.
- `status`: `kept` si pasa Bonferroni; si no, **`discarded`**, con su motivo y todos sus datos ("p = 0,04 > 0,0025", "no testable:
  12 con la señal"). Las descartadas se publican igual que las que se mantienen.
- pump-fun: la precisión y el recall se ponderan con `weight`.
- **Decisión: el log-rank supone tokens independientes, y en pump-fun están agrupados por página.** Propongo dar la p de pump-fun con
  un bootstrap por página del estadístico (como el IC de KM). La alternativa es marcar que su p es aproximada. Afecta a 3 pares: S1,
  S3 y Q1 en pump-fun.

## 6. Coste total

| Qué | Llamadas | Scope |
|---|---|---|
| Censo de las capturas 3 y 4 (S1 y S2) | ~380 `getMultipleAccounts` [inferido: ~37.700 mints / 100] | `rpc` / `contrast` |
| Token info de la muestra (S3) | ≤ 5.500 | `pipeline` / `tokeninfo` (ya presupuestado) |
| Q1 y Q2 | 0 | — |
