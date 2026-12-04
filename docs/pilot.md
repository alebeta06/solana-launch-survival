# Piloto — distribuciones de actividad para fijar la definición de "vivo"

Ejecutado el 2026-12-03 (descarga entre 19:34:16 y 19:36:07 UTC). **No es supervivencia**: son las
distribuciones con las que elegir los umbrales X, H y D. Los 300 tokens del piloto **quedan excluidos
del análisis final** (regla en CLAUDE.md).

**Convenciones** (las de `docs/spike.md`)
- **[medido]**: sale directamente de una respuesta guardada o de su cálculo sin red. **[inferido]**: es una interpretación.
- Los ficheros raw se citan por su prefijo `<carpeta>/<timestamp>_<seq>` relativo a `data/raw/spike/`. No se suben al repo.
- Abreviaturas: `PM(a1,…,a50)` = `/onchain/networks/solana/pools/multi/a1,…,a50`;
  `OH(p, m)` = `/onchain/networks/solana/pools/p/ohlcv/hour?limit=1000&token=m` (con `token` = el mint del
  token, para que el precio sea el suyo también en destinos donde vaya como quote).
- Scripts: `scripts/pilot/sample.ts` (sin red), `scripts/pilot/fetch.ts` y `scripts/pilot/analyze.ts` (sin red).
  Resultado completo (por grupo y por token, con sus ventanas): **`data/raw/pilot/analysis.json`**.

**Llamadas gastadas** (ledger, `question: "pilot"`): **381 de 600** (esperadas: ~381; 6 + 300 + 75).
Todas con 200. Ledger del proyecto: **2.609 de 3.000**.

## Muestra

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **50 tokens al azar por launchpad (300)**, sorteados sin red y guardados antes de pedir nada (`node:crypto randomInt`, Fisher–Yates, uno por mint). Marco: `cohorts-2026-12-02.jsonl` con < 7 días en `captured_at`, **excluidos los 2.474 pools y mints de las muestras d, e, f y h** del spike. Marco tras la exclusión: pump-fun 9.378 · meteora-dbc 11.490 · raydium-launchlab 3.088 · stonkfun 2.055 · letsbonk-fun 936 · bags-fm 586. | `data/raw/pilot/pilot-tokens.json`. | — |
| [medido] **Graduados (con `launchpad_details.completed` y destino)**: 75 de 300. meteora-dbc 44 · bags-fm 25 · stonkfun 3 · pump-fun 2 · raydium-launchlab 1 · letsbonk-fun 0. Coincide en orden de magnitud con e. | `PM(…)` × 6 → `pilot/2026-12-03T19-34-16-833Z_0001` … `pilot/2026-12-03T19-34-19-718Z_0006` (300 de 300 devueltos). | — |

## Descarga

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **381 llamadas, 381 × 200**: 6 `PM`, 300 `OH` de curvas y 75 `OH` de destinos. Ninguna serie tiene 1.000 velas (sin truncar) y ningún token se quedó sin OHLCV de la curva. | Curvas: `OH(B6qRsDJM…, DJWhEdLa…)` → `pilot/2026-12-03T19-34-19-982Z_0007` … `pilot/2026-12-03T19-35-46-063Z_0306`. Destinos: `pilot/2026-12-03T19-35-46-305Z_0307` … `pilot/2026-12-03T19-36-07-032Z_0381`. Índice: `data/raw/pilot/index-2026-12-03T19-34-16-080Z.json`. | — |
| **Limitación del piloto:** no se pidió `/tokens/{mint}/pools`. | — | [inferido] El volumen de pools que no son la curva ni el destino de `launchpad_details` (p. ej., los `pumpswap` de terceros de tokens de Meteora vistos en c) **no se cuenta**, así que la actividad está subestimada en esos tokens. |

## Método (sin red)

- **Volumen del token por hora** = velas de la curva que empiezan antes de `completed_at` + velas del destino desde la hora de `completed_at`. La curva después de graduar no cuenta (en los 75 graduados, la curva no tiene volumen tras `completed_at`). Se usa el volumen en USD de cada vela.
- **Ventanas de 24 h** desde el `pool_created_at` de la curva; ventana 0 = primeras 24 h. Cada vela va a la ventana de su hora de inicio, y la vela de la hora de creación (que empieza antes) va a la 0. [inferido] Los bordes de ventana tienen hasta 1 h de imprecisión.
- **Solo ventanas completas** en la descarga: fin de ventana ≤ 2026-12-03T19:00Z (la hora en punto anterior a la descarga, la misma para los 300). **Ningún token tiene completa la ventana 7**: los más antiguos (2026-11-25T19:xx) tienen ~7,98 días. Por eso se añade la ventana 6 (n = 21), y la 7 queda **sin dato**.
- **Hora activa** = hora con volumen ≥ $1. **Ventana activa** (para d) = volumen ≥ X **y** horas activas ≥ H. **Muerte** = primera racha de D ventanas completas inactivas. **Revive** = alguna ventana activa después de esa racha (solo entre los muertos con al menos una ventana completa después).
- Tokens por número de ventanas completas (todos): 0 → 2 · 1 → 101 · 2 → 41 · 3 → 29 · 4 → 40 · 5 → 41 · 6 → 25 · 7 → 21 (932 ventanas).

## Hallazgo previo: casi toda la actividad está en la hora de creación

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] **En 201 de 298 tokens (67 %) la única hora con volumen ≥ $1 es la de creación.** Por launchpad: bags-fm 41/50 · pump-fun 39/50 · raydium-launchlab 34/50 · letsbonk-fun 31/49 · meteora-dbc 31/50 · stonkfun 25/49. | `data/raw/pilot/analysis.json` → `tokens[].windows` y raw de cada `OH`. | [inferido] Una ventana de 24 h es muy gruesa para estos tokens: "vivo a 24 h" medirá casi solo "¿ha operado alguien después de la hora de creación?". Podría interesar un landmark en horas (no decidido). |

## a. Cuantiles del volumen por ventana (USD)

[medido] Ventanas 0, 1, 3, 6 y 7. Con n < 10, los cuantiles son poco fiables.

| Launchpad | Ventana | n | p10 | p25 | p50 | p75 | p90 |
|---|---|---|---|---|---|---|---|
| pump-fun | 0 | 50 | 13,63 | 58,79 | 206,05 | 951,19 | 2.000,71 |
| pump-fun | 1 | 42 | 0,00 | 0,00 | 0,00 | 0,00 | 2,01 |
| pump-fun | 3 | 23 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| pump-fun | 6 | 3 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| pump-fun | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| meteora-dbc | 0 | 50 | 0,29 | 1,61 | 1.176,90 | 6.538,91 | 21.105,37 |
| meteora-dbc | 1 | 38 | 0,00 | 0,00 | 0,00 | 0,01 | 0,01 |
| meteora-dbc | 3 | 22 | 0,00 | 0,00 | 0,00 | 0,00 | 0,01 |
| meteora-dbc | 6 | 3 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| meteora-dbc | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| raydium-launchlab | 0 | 50 | 374,40 | 676,53 | 1.006,19 | 2.033,45 | 9.541,11 |
| raydium-launchlab | 1 | 44 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| raydium-launchlab | 3 | 36 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| raydium-launchlab | 6 | 7 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| raydium-launchlab | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| letsbonk-fun | 0 | 49 | 430,74 | 916,05 | 2.058,10 | 7.638,65 | 17.428,04 |
| letsbonk-fun | 1 | 1 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| letsbonk-fun | 3 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| letsbonk-fun | 6 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| letsbonk-fun | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| stonkfun | 0 | 49 | 4,14 | 5,62 | 911,92 | 5.107,73 | 29.604,98 |
| stonkfun | 1 | 26 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| stonkfun | 3 | 15 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| stonkfun | 6 | 4 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| stonkfun | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| bags-fm | 0 | 50 | 15,18 | 24,43 | 1.969,86 | 3.754,84 | 5.179,16 |
| bags-fm | 1 | 46 | 0,00 | 0,00 | 0,00 | 0,00 | 0,01 |
| bags-fm | 3 | 31 | 0,00 | 0,00 | 0,00 | 0,00 | 0,03 |
| bags-fm | 6 | 4 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| bags-fm | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |
| ALL | 0 | 298 | 4,16 | 131,12 | 985,71 | 3.543,21 | 13.066,66 |
| ALL | 1 | 197 | 0,00 | 0,00 | 0,00 | 0,00 | 0,01 |
| ALL | 3 | 127 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| ALL | 6 | 21 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| ALL | 7 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato |

[inferido] La mediana pasa de ~$1.000 en la ventana 0 a **$0 desde la ventana 1** en todos los launchpads. Solo el p90 de la ventana 1 está por encima de 0 (máximo: $2,01 en pump-fun). En bags-fm y meteora-dbc la ventana 0 es bimodal (p25 de $24 y $1,61 frente a una mediana de $1.970 y $1.177).

## b. Horas activas por ventana (% de ventanas)

| Launchpad | Ventana | n | 0 | 1 | 2 | 3 | 4-6 | 7-12 | 13-24 |
|---|---|---|---|---|---|---|---|---|---|
| pump-fun | 0 | 50 | 4,0 | 82,0 | 4,0 | 0,0 | 6,0 | 0,0 | 4,0 |
| pump-fun | 1 | 42 | 88,1 | 7,1 | 0,0 | 0,0 | 2,4 | 0,0 | 2,4 |
| pump-fun | 3 | 23 | 95,7 | 0,0 | 4,3 | 0,0 | 0,0 | 0,0 | 0,0 |
| pump-fun | todas | 178 | 69,1 | 24,7 | 1,7 | 0,0 | 2,8 | 0,0 | 1,7 |
| meteora-dbc | 0 | 50 | 22,0 | 64,0 | 12,0 | 0,0 | 2,0 | 0,0 | 0,0 |
| meteora-dbc | 1 | 38 | 97,4 | 0,0 | 0,0 | 0,0 | 2,6 | 0,0 | 0,0 |
| meteora-dbc | 3 | 22 | 95,5 | 0,0 | 0,0 | 0,0 | 0,0 | 4,5 | 0,0 |
| meteora-dbc | todas | 165 | 73,9 | 19,4 | 3,6 | 0,0 | 1,8 | 1,2 | 0,0 |
| raydium-launchlab | 0 | 50 | 2,0 | 70,0 | 14,0 | 2,0 | 10,0 | 0,0 | 2,0 |
| raydium-launchlab | 1 | 44 | 95,5 | 2,3 | 2,3 | 0,0 | 0,0 | 0,0 | 0,0 |
| raydium-launchlab | 3 | 36 | 97,2 | 2,8 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 |
| raydium-launchlab | todas | 216 | 75,5 | 17,6 | 3,7 | 0,5 | 2,3 | 0,0 | 0,5 |
| letsbonk-fun | 0 | 49 | 2,0 | 63,3 | 16,3 | 2,0 | 14,3 | 2,0 | 0,0 |
| letsbonk-fun | 1 | 1 | 100,0 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 |
| letsbonk-fun | 3 | 0 | sin dato | sin dato | sin dato | sin dato | sin dato | sin dato | sin dato |
| letsbonk-fun | todas | 50 | 4,0 | 62,0 | 16,0 | 2,0 | 14,0 | 2,0 | 0,0 |
| stonkfun | 0 | 49 | 6,1 | 55,1 | 18,4 | 8,2 | 6,1 | 2,0 | 4,1 |
| stonkfun | 1 | 26 | 92,3 | 0,0 | 3,8 | 0,0 | 0,0 | 0,0 | 3,8 |
| stonkfun | 3 | 15 | 100,0 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 |
| stonkfun | todas | 129 | 62,8 | 20,9 | 7,8 | 3,1 | 2,3 | 0,8 | 2,3 |
| bags-fm | 0 | 50 | 0,0 | 82,0 | 14,0 | 2,0 | 0,0 | 2,0 | 0,0 |
| bags-fm | 1 | 46 | 97,8 | 2,2 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 |
| bags-fm | 3 | 31 | 96,8 | 3,2 | 0,0 | 0,0 | 0,0 | 0,0 | 0,0 |
| bags-fm | todas | 194 | 72,7 | 22,7 | 3,6 | 0,5 | 0,0 | 0,5 | 0,0 |
| ALL | 0 | 298 | 6,0 | 69,5 | 13,1 | 2,3 | 6,4 | 1,0 | 1,7 |
| ALL | 1 | 197 | 94,4 | 2,5 | 1,0 | 0,0 | 1,0 | 0,0 | 1,0 |
| ALL | 3 | 127 | 96,9 | 1,6 | 0,8 | 0,0 | 0,0 | 0,8 | 0,0 |
| ALL | todas | 932 | 67,8 | 23,2 | 4,5 | 0,8 | 2,5 | 0,5 | 0,8 |

## c. Ventanas con volumen 0 y en polvo (0 < volumen < $1)

| Launchpad | Ventanas (n) | Volumen 0 (%) | Polvo 0–1 $ (%) | Ventana 1: 0 / polvo (%) | Ventana 3: 0 / polvo (%) |
|---|---|---|---|---|---|
| pump-fun | 178 | 66,3 | 2,8 | 83,3 / 4,8 (n=42) | 91,3 / 4,3 (n=23) |
| meteora-dbc | 165 | 47,3 | 26,7 | 50,0 / 47,4 (n=38) | 72,7 / 22,7 (n=22) |
| raydium-launchlab | 216 | 74,5 | 0,9 | 95,5 / 0,0 (n=44) | 97,2 / 0,0 (n=36) |
| letsbonk-fun | 50 | 2,0 | 2,0 | 100,0 / 0,0 (n=1) | sin dato / sin dato (n=0) |
| stonkfun | 129 | 60,5 | 2,3 | 92,3 / 0,0 (n=26) | 100,0 / 0,0 (n=15) |
| bags-fm | 194 | 66,5 | 6,2 | 89,1 / 8,7 (n=46) | 80,6 / 16,1 (n=31) |
| ALL | 932 | 60,6 | 7,2 | 82,2 / 12,2 (n=197) | 88,2 / 8,7 (n=127) |

[inferido] **El polvo se concentra en meteora-dbc** (26,7 % de sus ventanas; 47,4 % de su ventana 1). Cuadra con las operaciones de $0,002–0,008 vistas en los destinos `meteora-damm-v2` en c. En los demás launchpads es del 0,9–6,2 %. Un umbral X ≥ $10 lo deja fuera con mucho margen.

## d. Mueren y reviven, por combinación (todos los launchpads)

[medido] "En riesgo" = tokens con al menos D ventanas completas. "Muertos desde la ventana 0" = la racha empieza en la ventana 0, es decir, el token nunca pasó el umbral. **% reviven = reviven / muertos con ventanas posteriores.**

| X ($) | H (h) | D | En riesgo | Mueren | % | Muertos desde la ventana 0 | Muertos con ventanas posteriores | Reviven | % reviven |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 1 | 1 | 298 | 199 | 66,8 | 43 | 158 | 2 | 1,3 |
| 10 | 1 | 2 | 197 | 158 | 80,2 | 36 | 127 | 0 | 0,0 |
| 10 | 1 | 3 | 156 | 127 | 81,4 | 31 | 93 | 0 | 0,0 |
| 10 | 2 | 1 | 298 | 264 | 88,6 | 233 | 188 | 1 | 0,5 |
| 10 | 2 | 2 | 197 | 187 | 94,9 | 162 | 148 | 0 | 0,0 |
| 10 | 2 | 3 | 156 | 148 | 94,9 | 129 | 117 | 0 | 0,0 |
| 10 | 3 | 1 | 298 | 279 | 93,6 | 264 | 191 | 1 | 0,5 |
| 10 | 3 | 2 | 197 | 190 | 96,4 | 179 | 152 | 0 | 0,0 |
| 10 | 3 | 3 | 156 | 152 | 97,4 | 143 | 121 | 0 | 0,0 |
| 10 | 6 | 1 | 298 | 293 | 98,3 | 286 | 193 | 1 | 0,5 |
| 10 | 6 | 2 | 197 | 193 | 98,0 | 189 | 154 | 1 | 0,6 |
| 10 | 6 | 3 | 156 | 153 | 98,1 | 151 | 124 | 0 | 0,0 |
| 100 | 1 | 1 | 298 | 204 | 68,5 | 73 | 167 | 1 | 0,6 |
| 100 | 1 | 2 | 197 | 167 | 84,8 | 62 | 132 | 0 | 0,0 |
| 100 | 1 | 3 | 156 | 132 | 84,6 | 50 | 102 | 0 | 0,0 |
| 100 | 2 | 1 | 298 | 264 | 88,6 | 235 | 188 | 0 | 0,0 |
| 100 | 2 | 2 | 197 | 188 | 95,4 | 165 | 150 | 0 | 0,0 |
| 100 | 2 | 3 | 156 | 150 | 96,2 | 132 | 118 | 0 | 0,0 |
| 100 | 3 | 1 | 298 | 279 | 93,6 | 265 | 191 | 0 | 0,0 |
| 100 | 3 | 2 | 197 | 191 | 97,0 | 181 | 153 | 0 | 0,0 |
| 100 | 3 | 3 | 156 | 153 | 98,1 | 145 | 122 | 0 | 0,0 |
| 100 | 6 | 1 | 298 | 293 | 98,3 | 286 | 193 | 0 | 0,0 |
| 100 | 6 | 2 | 197 | 193 | 98,0 | 189 | 154 | 0 | 0,0 |
| 100 | 6 | 3 | 156 | 154 | 98,7 | 152 | 125 | 0 | 0,0 |
| 1000 | 1 | 1 | 298 | 237 | 79,5 | 153 | 176 | 0 | 0,0 |
| 1000 | 1 | 2 | 197 | 176 | 89,3 | 112 | 143 | 0 | 0,0 |
| 1000 | 1 | 3 | 156 | 143 | 91,7 | 92 | 107 | 0 | 0,0 |
| 1000 | 2 | 1 | 298 | 267 | 89,6 | 242 | 189 | 0 | 0,0 |
| 1000 | 2 | 2 | 197 | 189 | 95,9 | 171 | 152 | 0 | 0,0 |
| 1000 | 2 | 3 | 156 | 152 | 97,4 | 138 | 119 | 0 | 0,0 |
| 1000 | 3 | 1 | 298 | 280 | 94,0 | 267 | 192 | 0 | 0,0 |
| 1000 | 3 | 2 | 197 | 192 | 97,5 | 183 | 154 | 0 | 0,0 |
| 1000 | 3 | 3 | 156 | 154 | 98,7 | 147 | 122 | 0 | 0,0 |
| 1000 | 6 | 1 | 298 | 293 | 98,3 | 287 | 193 | 0 | 0,0 |
| 1000 | 6 | 2 | 197 | 193 | 98,0 | 190 | 155 | 0 | 0,0 |
| 1000 | 6 | 3 | 156 | 155 | 99,4 | 153 | 125 | 0 | 0,0 |

Desglose por launchpad, para X = $10 y H = 1:

| Launchpad | X | H | D | En riesgo | Mueren (%) | Desde la ventana 0 | Con ventanas posteriores | Reviven |
|---|---|---|---|---|---|---|---|---|
| pump-fun | 10 | 1 | 1 | 50 | 39 (78,0) | 4 | 31 | 0 |
| pump-fun | 10 | 1 | 2 | 42 | 31 (73,8) | 4 | 22 | 0 |
| meteora-dbc | 10 | 1 | 1 | 50 | 40 (80,0) | 21 | 30 | 0 |
| meteora-dbc | 10 | 1 | 2 | 38 | 30 (78,9) | 18 | 25 | 0 |
| raydium-launchlab | 10 | 1 | 1 | 50 | 44 (88,0) | 1 | 40 | 1 |
| raydium-launchlab | 10 | 1 | 2 | 44 | 40 (90,9) | 1 | 33 | 0 |
| letsbonk-fun | 10 | 1 | 1 | 49 | 3 (6,1) | 2 | 0 | 0 |
| letsbonk-fun | 10 | 1 | 2 | 1 | 0 (0,0) | 0 | 0 | 0 |
| stonkfun | 10 | 1 | 1 | 49 | 27 (55,1) | 13 | 17 | 0 |
| stonkfun | 10 | 1 | 2 | 26 | 17 (65,4) | 11 | 17 | 0 |
| bags-fm | 10 | 1 | 1 | 50 | 46 (92,0) | 2 | 40 | 1 |
| bags-fm | 10 | 1 | 2 | 46 | 40 (87,0) | 2 | 30 | 0 |

[medido] **Revividos con X = $10, H = 1, D = 1: 2 de 158.**
- `BW6RXatDUP5nZWFW5xzpAkxwhpsBpKjJqZiaQtkGBAGS` (bags-fm), con ventanas ($4.511 / 10 h), ($342 / 1 h), ($0), ($346 / 1 h), ($3,88 / 1 h), ($0): curva → `pilot/2026-12-03T19-34-21-378Z_0012`.
- `sYuDRP9oHnGUaNeg6MfPTP1fwCxWLtkEAcmWmatdUV8` (raydium-launchlab), con ($771 / 1 h), ($0), ($71,56 / 1 h), ($0), ($0): curva → `pilot/2026-12-03T19-35-21-089Z_0221`.

En los dos, la "resurrección" es una sola hora de actividad.

[inferido] Los % de muertos **no son comparables entre launchpads**: dependen de cuántas ventanas tiene cada token (letsbonk-fun solo tiene 1, porque su ID empieza el 2026-12-01). Esto no es supervivencia; para eso hace falta Kaplan-Meier con censura.

## e. Ventanas con volumen > 0 y precio plano (high == low en todas sus velas)

| Launchpad | Ventanas con volumen > 0 | Precio plano | % | Planas con ≥ 10 $ |
|---|---|---|---|---|
| pump-fun | 60 | 0 | 0,0 | 0 |
| meteora-dbc | 87 | 0 | 0,0 | 0 |
| raydium-launchlab | 55 | 0 | 0,0 | 0 |
| letsbonk-fun | 49 | 1 | 2,0 | 0 |
| stonkfun | 51 | 1 | 2,0 | 0 |
| bags-fm | 65 | 0 | 0,0 | 0 |
| ALL | 367 | 2 | 0,5 | 0 |

[medido] **2 de 367 ventanas con volumen (0,5 %)**, ambas con menos de $10. [inferido] En esta muestra no hay señal de bots que muevan volumen sin mover precio. Con velas horarias esto no descarta bots que sí muevan el precio.

## Límites

| Límite | Detalle |
|---|---|
| Sin `/tokens/{mint}/pools` | Volumen de otros pools del token no contado (ver Descarga). |
| Seguimiento corto | Como mucho 7 ventanas completas (ventana 7: sin dato); la ventana 6 tiene n = 21. Pocos tokens tienen margen para revivir tras 2–3 ventanas inactivas (D = 3: 93–125 con ventanas posteriores). |
| OHLCV retroactivo | [medido en c] Pueden aparecer velas hacia atrás. La prueba de estabilidad (h) aún no tiene el día 1. |
| Bordes de ventana | Asignación por hora de inicio de la vela: hasta 1 h de imprecisión. |
| Muestra pequeña por launchpad | 50 tokens; las cifras por launchpad tienen mucha varianza (sobre todo las de ventanas ≥ 3). |

## Propuesta de umbrales (NO fijados: los decide Alejandro)

[inferido] Propuesta: **X = $10, H = 1, D = 2.**

- **H = 1.** Con H ≥ 2, el 78–96 % de los tokens quedan "muertos desde la ventana 0" (de 233 a 286 de 298), porque el 69,5 % de las ventanas 0 tienen exactamente 1 hora activa. Con H = 1, el umbral clasifica la vida real del token en lugar de declararlo muerto al nacer. Después de la ventana 0, H casi no cambia nada: las ventanas posteriores activas son muy raras.
- **X = $10.** Queda 10 veces por encima del polvo (< $1: 7,2 % de las ventanas, sobre todo en meteora-dbc), y apenas hay ventanas planas que hagan pensar en bots (0,5 %). Con X = $100, los muertos desde la ventana 0 pasan de 43 a 73 (de 14 % a 24 %), y la tasa de revividos ya es casi 0 con X = $10. Subir X no compra precisión y sí cambia el arranque.
- **D = 2.** Con X = $10 y H = 1, **los revividos son 2 de 158 con D = 1 (1,3 %) y 0 de 127 con D = 2**. Con Kaplan-Meier, el momento de la muerte es el inicio de la racha, así que D no retrasa la fecha de muerte. Solo exige una ventana más de seguimiento para confirmarla. Alternativa razonable: **D = 1**, si se acepta un 1,3 % de falsos muertos a cambio de no perder la última ventana de cada token por censura.
- **Decisión aparte, que no se puede tomar con el piloto:** qué hacer con los tokens que no pasan el umbral ni en la ventana 0 (43 de 298 con X = $10 y H = 1). Hay dos opciones: contarlos como muertos en t = 0 o excluirlos como "nunca vivos". Cambia la curva de supervivencia desde el primer punto.

## Decisión (Alejandro, 2026-12-03)

Regla vigente en `CLAUDE.md` → "Definición de 'vivo' y diseño de señales (regla vigente)", implementada en
`src/survival/death.ts` (tests en `tests/death.test.ts`). Una fila por decisión, con su valor vigente. Las
correcciones del mismo día se anotan en la misma fila. Las cifras del porqué salen de las tablas de arriba.

| Decisión | Valor vigente | Por qué (tabla del piloto) |
|---|---|---|
| Hora activa | volumen ≥ $1 | Separa el polvo (< $1: 7,2 % de las ventanas, 26,7 % en meteora-dbc) de las operaciones reales ([c](#c-ventanas-con-volumen-0-y-en-polvo-0--volumen--1)). |
| Hora sostenida | hora activa **y** volumen de h−23..h (ventana móvil) ≥ $10 | X = $10 queda 10 veces por encima del polvo. H = 1, porque con H ≥ 2 entre el 78 % y el 96 % de los tokens saldrían muertos desde la ventana 0 ([b](#b-horas-activas-por-ventana--de-ventanas), [d](#d-mueren-y-reviven-por-combinación-todos-los-launchpads)). |
| h\* y hora de creación virtual | la creación es una hora sostenida **virtual en h = −1**. h\* = la primera hora sostenida (la virtual incluida) sin otra hora sostenida en h\*+1..h\*+48. Sin hora sostenida en 0..47 → h\* = −1 | Con D = 2 (48 h) no revive ninguno de 127, frente a 2 de 158 con D = 1 ([d](#d-mueren-y-reviven-por-combinación-todos-los-launchpads)). La hora virtual trata igual a un token sin actividad que a uno que se para: solo muere si se han observado 48 h. *Corregido el 3 dic: antes, "sin ninguna hora sostenida → muerto en t = 0"; y antes aún, "los que no alcanzan el umbral en las primeras 24 h → muertos en t = 0".* |
| Muerte | **T = h\* + 1** (horas desde la creación, convención de final de la hora). Con h\* = −1, **T = 0**. Los muertos en T = 0 se publican también aparte | En 201 de 298 tokens, toda la actividad ≥ $1 está en la hora de creación ([hallazgo previo](#hallazgo-previo-casi-toda-la-actividad-está-en-la-hora-de-creación)): hace falta resolución horaria, no ventanas de 24 h. Con la regla vigente, **37 de 300 muertos en T = 0** ([recálculo](#recálculo-con-la-regla-de-muerte-exacta)). *Corregido el 3 dic: antes, "muere en la hora siguiente a su última hora activa si después hay ≥ 48 h con < $10 en cada 24 h (X = $10, H = 1, D = 2)", que era ambigua: un goteo de $1–9 movía la "última hora activa".* |
| Censura | si h\*+1..h\*+48 no se ha observado entero (fecha de descarga − margen de estabilidad) → **censurado** en **T = lastObservedHour + 1** | El OHLCV puede añadir velas hacia atrás (`docs/spike.md` § c). El margen sale de la prueba de estabilidad (§ h), que aún no tiene el día 1. Con final de la hora, muertos y censurados usan el mismo reloj. *Corregido el 3 dic: antes, T = lastObservedHour.* |
| Reviviscencia | hora sostenida después de h\* + 48: no cambia T, se cuenta y se publica | Con la regla vigente: 1 de 186 muertos con reviviscencia observable ([recálculo](#recálculo-con-la-regla-de-muerte-exacta)). |
| Volumen del token | curva hasta `completed_at` + destino desde `completed_at` + **demás pools del token** (`/tokens/{mint}/pools` en el análisis final) | Corrige la limitación de este piloto, en el que no se pidió y la actividad puede estar subestimada ([Descarga](#descarga); en meteora-dbc, ver el [recálculo](#recálculo-con-la-regla-de-muerte-exacta)). |
| Horizontes | **1 h, 6 h, 24 h, 7 d y 14 d**; precisión ±1 h por el borde de la vela de creación | La actividad se concentra en las primeras horas ([a](#a-cuantiles-del-volumen-por-ventana-usd), [b](#b-horas-activas-por-ventana--de-ventanas)). La vela de la hora de creación empieza antes de la creación ([Método](#método-sin-red)). *Corregido el 3 dic: antes, ventanas de 24 h, 7 d y 14 d (decisiones tras el spike).* |
| Sensibilidad | todo se publica también con X = $100 (umbral de 24 h de la hora sostenida) | X = $100 cambia sobre todo el arranque: muertos desde la ventana 0, de 43 a 73 ([d](#d-mueren-y-reviven-por-combinación-todos-los-launchpads)). |
| Señales | **P1** (sobrevivir a la primera hora): solo con lo conocido al crear el token (launchpad y metadatos). **P2** (entre los vivos a +1 h, llegar a 7 d y a 14 d): con las señales de la primera hora. Nada posterior a +1 h es predictor | Evita el sesgo de tiempo inmortal. Como más de la mitad muere en la primera hora (T ≤ 1: 54,3 %, [recálculo](#recálculo-con-la-regla-de-muerte-exacta)), una sola pregunta con landmark a +1 h dejaría fuera justo el caso más frecuente. *Corregido el 3 dic: antes, una sola pregunta con landmark a +1 h (decisiones tras el spike).* |
| Exclusión del piloto | los 300 tokens de `data/raw/pilot/pilot-tokens.json` no entran en el análisis final | Con ellos se han elegido los umbrales: usarlos también para medir sesgaría el resultado. |

[medido] Las tasas de revividos de [d](#d-mueren-y-reviven-por-combinación-todos-los-launchpads) usan ventanas ancladas en la creación. Con la regla vigente están recalculadas abajo, sin red y con los mismos datos.

## Recálculo con la regla de muerte exacta

**Versión final del 3 dic**, con hora de creación virtual en h = −1 y convención de final de la hora. **Corrige
el recálculo anterior de hoy**, que daba 43 muertos en t = 0 y censuraba en T = lastObservedHour.

Script sin red: `scripts/pilot/death-recompute.ts`, que aplica `deathOf` de `src/survival/death.ts` a los 300 tokens.
Resultado por token: `data/raw/pilot/death-recompute.json`.

- **Serie horaria** desde la hora de creación (h = 0 = la vela que contiene `pool_created_at`). Volumen = velas de la curva que empiezan antes de `completed_at` + velas del destino desde la hora de `completed_at`. **Sin otros pools** (limitación del piloto).
- **Última hora observada** = la última hora completa antes de la descarga del token. **Margen de estabilidad = 0**, porque aún no está fijado; con margen habría más censurados.
- **"Muertos con T ≤ x"** = muertos con T ≤ x, sobre **todos** los tokens (censurados incluidos en el denominador). **No es supervivencia**: es solo para comparar. Los censurados pueden morir antes de x.
- **Reviviscencias**: tokens con al menos una, sobre los muertos con más de 48 h observadas después de h\* (los únicos en los que se puede ver; incluye h\* = −1).

| Launchpad | n | Muertos en T = 0 | Muertos con T ≤ 1 | T ≤ 6 | T ≤ 24 | Censurados (sin hora sostenida) | Reviviscencias (tokens / muertos con reviviscencia observable) | Horas observadas (mín. / mediana) |
|---|---|---|---|---|---|---|---|---|
| pump-fun | 50 | 4 (8,0 %) | 70,0 % | 72,0 % | 76,0 % | 12 (24,0 %; 0) | 0 / 38 (0,0 %) | 25 / 94 |
| meteora-dbc | 50 | 19 (38,0 %) | 70,0 % | 76,0 % | 76,0 % | 12 (24,0 %; 2) | 0 / 37 (0,0 %) | 29 / 86 |
| raydium-launchlab | 50 | 1 (2,0 %) | 64,0 % | 76,0 % | 84,0 % | 6 (12,0 %; 0) | 1 / 44 (2,3 %) | 26 / 123 |
| letsbonk-fun | 50 | 0 (0,0 %) | 2,0 % | 2,0 % | 2,0 % | 49 (98,0 %; 2) | 0 / 1 (0,0 %) | 24 / 40 |
| stonkfun | 50 | 11 (22,0 %) | 42,0 % | 44,0 % | 44,0 % | 27 (54,0 %; 2) | 0 / 22 (0,0 %) | 24 / 50 |
| bags-fm | 50 | 2 (4,0 %) | 78,0 % | 88,0 % | 90,0 % | 4 (8,0 %; 0) | 0 / 44 (0,0 %) | 25 / 107 |
| ALL | 300 | 37 (12,3 %) | 54,3 % | 59,7 % | 62,0 % | 110 (36,7 %; 6) | 1 / 186 (0,5 %) | 24 / 77 |

[medido]
- **Muertos en T = 0: 37 de 300 (12,3 %)**, frente a 43 con la versión anterior: los **6 tokens sin hora sostenida y con < 48 h observadas** (2 en letsbonk-fun, 2 en meteora-dbc y 2 en stonkfun) pasan a censurados.
- **Ningún muerto en T = 0 tiene reviviscencia**: ningún token tiene su primera hora sostenida en la 48 o después.
- **Muertos con T ≤ 1: 54,3 %.**
- **Reviviscencias: 1 de 186 (0,5 %)**: `sYuDRP9oHnGUaNeg6MfPTP1fwCxWLtkEAcmWmatdUV8` (raydium-launchlab), con h\* = 0, T = 1 y 1 hora sostenida después de h\* + 48.
- `BW6RXatD…` (bags-fm), que salía revivido en [d](#d-mueren-y-reviven-por-combinación-todos-los-launchpads), no lo es con la regla horaria: sus horas de $342 (día 1) y $346 (día 3) están a ≤ 48 h, así que h\* = 90, T = 91, sin reviviscencias.

[inferido]
- **Los censurados (36,7 %) no son "vivos"**: casi todos son tokens con poca observación, a los que les faltan las 48 h después de h\*. letsbonk-fun tiene un 98 % de censurados, con una mediana de 40 h observadas, porque su ID empieza el 2026-12-01. Con 14 días de seguimiento la proporción caerá, pero los tokens de los últimos ~2 días antes de la descarga siempre saldrán censurados.
- **En meteora-dbc, los muertos en T = 0 (19 de 50, 38,0 %) pueden estar inflados**: el piloto no incluye los demás pools del token, y en el conjunto A del spike (`docs/spike.md` § c) **12 de 17 tokens de Meteora DBC tenían también un pool en `pumpswap`**. Si la actividad de un token pasa a otro pool que no sea el destino de `launchpad_details`, aquí cuenta como muerto. En el análisis final se resuelve pidiendo `/tokens/{mint}/pools`.

## Prueba de humo de Kaplan-Meier — PILOTO, EXCLUIDO, SOLO PARA COMPROBAR LA FORMA DE LA CURVA

**Esto no es un resultado.** Los 300 tokens del piloto están excluidos de toda cifra del estudio. Aquí solo se comprueba que `km.ts` y
`logrank.ts` funcionan con filas reales y que la forma de las curvas tiene sentido. Script: `scripts/pilot/km-smoke.ts` (sin red), sobre
`data/raw/pilot/death-recompute.json` (regla vigente, margen 0). Salida: `data/raw/pilot/km-smoke.json`. Formato: S(t) [IC 95 % Greenwood log-log]
(filas reales en riesgo después del horizonte). "sin dato" = menos de 30 en riesgo.

**Censura de la regla vigente** (`deathOf`: censurado en T = lastObservedHour + 1). Log-rank entre los 6 launchpads:
chi² 96.4, gl 5, p 3.0e-19.

| Launchpad | n | Muertos | S(0 h) | S(1 h) | S(6 h) | S(24 h) |
|---|---|---|---|---|---|---|
| bags-fm | 50 | 46 | 96.0 % [84.9–99.0] (48) | sin dato (11) | sin dato (6) | sin dato (5) |
| letsbonk-fun | 50 | 1 | 100.0 % (50) | 98.0 % [86.6–99.7] (49) | 98.0 % [86.6–99.7] (49) | 98.0 % [86.6–99.7] (48) |
| meteora-dbc | 50 | 38 | 62.0 % [47.1–73.8] (31) | sin dato (15) | sin dato (12) | sin dato (12) |
| pump-fun | 50 | 38 | 92.0 % [80.1–96.9] (46) | sin dato (15) | sin dato (14) | sin dato (12) |
| raydium-launchlab | 50 | 44 | 98.0 % [86.6–99.7] (49) | sin dato (18) | sin dato (12) | sin dato (8) |
| stonkfun | 50 | 23 | 78.0 % [63.8–87.2] (39) | sin dato (29) | sin dato (28) | sin dato (27) |

**Censura en h\* (diagnóstico, NO es la regla)**: mientras la ventana de 48 h de h\* no esté completa, lo único que se sabe es T > h\*,
porque la muerte se fecharía hacia atrás en h\* + 1. Con h\* = −1 no hay información. Log-rank: chi² 56.6, gl 5,
p 6.0e-11.

| Launchpad | n | Muertos | S(0 h) | S(1 h) | S(6 h) | S(24 h) |
|---|---|---|---|---|---|---|
| bags-fm | 50 | 46 | 96.0 % [84.9–99.0] (46) | sin dato (9) | sin dato (4) | sin dato (1) |
| letsbonk-fun | 50 | 1 | sin dato (18) | sin dato (10) | sin dato (7) | sin dato (1) |
| meteora-dbc | 50 | 38 | sin dato (23) | sin dato (5) | sin dato (2) | sin dato (2) |
| pump-fun | 50 | 38 | 92.0 % [80.1–96.9] (38) | sin dato (7) | sin dato (6) | sin dato (4) |
| raydium-launchlab | 50 | 44 | 98.0 % [86.6–99.7] (45) | sin dato (14) | sin dato (8) | sin dato (2) |
| stonkfun | 50 | 23 | sin dato (24) | sin dato (13) | sin dato (10) | sin dato (6) |

| Respuesta | Evidencia | Sin resolver |
|---|---|---|
| [medido] Las funciones corren con filas reales. Con n = 50 por launchpad, casi todo queda en "sin dato" a partir de 1 h, que es lo que debe pasar con el umbral de 30. | `km-smoke.json`. | — |
| [medido] **Con la censura de la regla, letsbonk-fun da S(24 h) = 98,0 %.** Pero 49 de sus 50 tokens están censurados (30 de ellos con h\* = 0), todos con menos de 48 h observadas (entre 24 y 44 h). Con la censura en h\*, el mismo launchpad da "sin dato" en todos los horizontes. | `death-recompute.json` → `rows` (dex = letsbonk-fun); `km-smoke.json` → `variants`. | [inferido] **La censura en lastObservedHour + 1 sesga la supervivencia al alza.** Un token censurado con la ventana de h\* incompleta se cuenta como vivo en horizontes en los que probablemente acabará fechado como muerto (en h\* + 1; las reviviscencias son el 0,5 %). En el piloto: 110 censurados, 104 con h\* ≥ 0 y 92 con h\* + 1 ≤ 24. **La regla es de Alejandro: no se ha cambiado.** |
