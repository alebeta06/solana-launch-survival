# Solana Launch Survival

Independent project; not affiliated with or endorsed by CoinGecko or Superteam.

Working notes in docs/ (spike, pilot, chain, plans) are in Spanish; docs/FINDINGS.md will be in English.

A live survival study of tokens launched on six Solana launchpads: what fraction is still traded after 1 h, 6 h, 24 h, 7 d and 14 d,
and which signals visible at launch predict it — measured with right-censoring, never with a naive "% alive".

- **Live app:** TODO(12-dic)
- **Video (≤ 3 min, audio dubbed from Spanish):** TODO(12-dic)

Built for the Long Tail hackathon (CoinGecko × Superteam), track Analytics, Data & Media.

---

## The question, and why the obvious way gets it wrong

*How many tokens from each launchpad survive, and can you tell at launch which ones will?*

The obvious way to answer it gives the wrong number, for three reasons this project measures instead of assuming:

1. **"Alive" by reserve is not alive.** A pool's `reserve_in_usd` measures what is left in it, not whether anyone trades the token.
   A dead bonding curve keeps roughly the reserve of a new one. We define "alive" by sustained trading activity and publish both
   definitions side by side, on the same tokens, with "active now" and revivals next to them.
   Result: TODO(12-dic)
2. **The long tail of megafilter is not the cohort.** `onchain/pools/megafilter` stops listing most pools after about a week. What it
   still lists at 30 days is what the API keeps, not what was launched: a study built on that tail sees a tiny, selected remainder.
   In that tail, revivals are far more frequent than in the cohorts we follow from birth, even with the observation time matched;
   selection by megafilter fits that, but an effect of the launch period cannot be ruled out ([docs/FINDINGS.md](docs/FINDINGS.md) F2, F4).
   That is why there is no "30-day survival" here: it cannot be measured honestly, and the app says so.
   Result: TODO(12-dic)
3. **Young tokens are censored, not dead or alive.** A token launched 5 days ago cannot count as dead or alive at 7 days. We use
   Kaplan-Meier with right-censoring.

## Screenshots

TODO(12-dic): 2–4 screenshots or GIFs (Overview, survival curves, obvious vs correct, check a token).

## How the CoinGecko API is used

All on-chain market data comes from the CoinGecko API (GeckoTerminal on-chain endpoints, Pro base URL), authenticated with the
`x-cg-pro-api-key` header (the key never goes in a URL, a log or a raw file).

| Endpoint | What for | Calls |
|---|---|---|
| `GET /onchain/pools/megafilter?networks=solana&dexes=<launchpad>&sort=pool_created_at_desc` | Capture each day's cohort of new pools (addresses) **before** megafilter prunes them; pump-fun by a random sample of pages, the other launchpads in full | 1 per page of 20 pools · total TODO(12-dic) |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | `launchpad_details` (graduated, `completed_at`, destination pool) — the only graduation criterion we use — and `reserve_in_usd` for the "obvious way" | 1 per block of up to 50 pools (curves, then destinations) · total TODO(12-dic) |
| `GET /onchain/networks/solana/tokens/{mint}/pools?include_inactive_source=true` | Every other pool where the token is the base, so its volume counts too. `include_inactive_source` because the pools of dead tokens are exactly the ones we need | 1 per token, plus one per extra page of 20 (at most 10) · total TODO(12-dic) |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?limit=1000` | Hourly volume series from creation: the input of the "alive" rule (`ohlcv/day` was used only in the feasibility spike) | 1 per pool, more if it has over 1,000 candles (at most 5 pages) · total TODO(12-dic) |
| `GET /onchain/networks/solana/tokens/{mint}/info` | CoinGecko's `mint_authority` and `freeze_authority`, contrasted with the chain on a 120-token sample ([docs/spike.md](docs/spike.md) § f, F1). The pipeline can store a token-info sample (`run.ts --tokeninfo N`), but no published figure uses it: its fields are excluded as signals (read days after creation: leakage) | 1 per sampled token · total TODO(12-dic) |
| `GET /key` | Monthly calls used and remaining, read before spending (`scripts/spike-key.ts`) | total TODO(12-dic) |

- **Authentication.** Only through the `x-cg-pro-api-key` header (`scripts/lib/cg.ts`, `web/lib/server/coingecko.ts`); the key is never
  put in a URL and is redacted from everything written to disk.
- **Budget and ledger.** Every request goes through a client with a rate limiter (450 RPM, under the plan's 500), retries with backoff,
  and an append-only ledger per scope (`data/raw/<scope>/ledger.jsonl`, one line per attempt, retries included). Each scope has a hard
  cap and per-question sub-budgets (`scripts/lib/cg.ts`, `scripts/lib/budget.ts`); a request that would cross them is refused before it
  is sent. Calls spent: TODO(12-dic).
- **Attribution.** CoinGecko data is attributed right next to each block of data that shows it, following CoinGecko's official
  attribution guide (`web/components/common.tsx`, checked by `web/tests/attribution.test.tsx`).
- **Traps we measured, so a reader does not fall into them:**
  - Megafilter prunes: most pools stop being listed after about 7 days, so cohorts must be captured forward, not reconstructed backwards
    ([docs/spike.md](docs/spike.md) § b).
  - `tokens/multi?include=top_pools` returns a single pool per token. That is what the docs describe ("the most liquid pool"), not a bug,
    but the plural invites using it as the token's list of pools, which loses the volume of the others. We use `tokens/{mint}/pools`
    ([docs/FINDINGS.md](docs/FINDINGS.md) F3).
  - "Has a pool on another dex" is not graduation: it gives false positives. We use `launchpad_details` ([docs/spike.md](docs/spike.md) § e).
  - We once saw a candle appear ~7 days after its hour ([docs/spike.md](docs/spike.md) § c). Re-reading 40 pools until they were 7–8.7 days old found no retroactive, changed or missing candle (0 of 40; at most ~7.5 % of pools at 95 %, [docs/spike.md](docs/spike.md) § h). Series are still downloaded as late as the deadline allows.

## How Solana is used

- **Tokens from six Solana launchpads:** pump-fun, meteora-dbc, raydium-launchlab, letsbonk-fun, bags-fm and stonkfun.
- **On-chain census with the Solana RPC (Helius).** For every mint in the captured cohorts, `getMultipleAccounts` with
  `encoding: "jsonParsed"`, 100 accounts per call, checked position by position (a missing account comes back as `null` in its slot)
  (`scripts/rpc/census.ts`). It reads the mint account: SPL Token or Token-2022, mint and freeze authority, and the Token-2022
  extensions that give powers beyond them — `transferFeeConfig`, `transferHook`, `permanentDelegate`, `mintCloseAuthority`,
  `defaultAccountState` (`scripts/rpc/lib/census-lib.ts`, `scripts/rpc/census-analyze.ts`;
  [docs/chain.md](docs/chain.md), [docs/FINDINGS.md](docs/FINDINGS.md) F1). Figures: TODO(12-dic)
- **Who holds those powers: PDA or wallet.** The transfer-fee config and withdraw authorities and the transfer-hook authority are
  classified as `pda` (off the ed25519 curve: no private key exists) or `wallet` (on the curve), with the same point-decompression
  test as `PublicKey.isOnCurve`, written with BigInt and no dependencies (`src/chain/ed25519.ts`).
- **Contrast with CoinGecko's token info (F1).** The token info has no field for transfer fees, extensions or hooks; of the
  authorities it gives only `mint_authority` and `freeze_authority`. Those two are compared with the chain on the 120-token sample of
  the spike (`contrast_f` in `data/raw/rpc/census-union.summary.json`; [docs/FINDINGS.md](docs/FINDINGS.md) F1). Figures: TODO(12-dic)
- **Why the RPC is needed:** the token program and its extensions are read from the mint account itself, and CoinGecko's mint and
  freeze authority fields are checked against the chain (where CoinGecko answers `null`, the chain says what the authorities really
  are). The contrast is published either way, agreement included. The RPC client has its own
  scope, cap and ledger (`scripts/lib/helius.ts`), and its URL (which carries the key) is never logged.

## Method

Details and the history of each decision: [docs/pilot.md](docs/pilot.md) (definition of "alive"), [docs/pipeline-plan.md](docs/pipeline-plan.md)
(pipeline), [docs/signals-plan.md](docs/signals-plan.md) (signals), [docs/FINDINGS.md](docs/FINDINGS.md) (every finding with its evidence).

- **Alive.** An *active hour* has ≥ $1 of volume; a *sustained hour* is an active hour whose trailing 24 h volume is ≥ $10. A token
  dies at the first sustained hour not followed by another within 48 h (creation counts as a sustained hour at h = −1). Revivals do
  not move the time of death; they are counted and published. Sensitivity: everything is also computed with $100 instead of $10.
  Implemented as a pure function, `src/survival/death.ts`.
- **Token volume** = bonding curve until graduation + destination pool from graduation + every other pool of the token. Liquidity left
  in a curve after graduation is not tradable and does not count.
- **Kaplan-Meier with right-censoring** (`src/survival/km.ts`): every token that has not died is censored at its own download − 48 h
  (administrative censoring, since 13 Dec), which depends only on its age; tokens not dead with fewer than 48 h observed are "not followed
  48 h", out of the curves and counted apart. The rule before 13 Dec (censoring at the last sustained hour) is a sensitivity variant.
  Horizons: 1 h, 6 h, 24 h, 7 d, 14 d; with fewer than 30 tokens at risk a point is published as "no data".
- **Signals in two questions**, nothing after +1 h used as a predictor (immortal-time bias):
  P1 (surviving the first hour) with only what is known at creation; P2 (among tokens alive at +1 h, reaching 7 d and 14 d) with a
  **landmark** at +1 h (`src/survival/landmark.ts`) and first-hour signals.
- **Per signal, never averaged:** precision, recall, n and period, plus a log-rank test with **Bonferroni** correction over the
  m = 12 signals tested (`src/survival/signals.ts`, `src/survival/logrank.ts`). Signals that predict nothing are published as discarded.
- **pump-fun is a sample of megafilter pages**, so its confidence intervals and signal decisions use a **bootstrap that resamples whole
  pages** (`src/survival/bootstrap.ts`), not formulas that assume independent tokens.
- **Every figure comes from a generated file** (`data/findings/*.json`, with its query, parameters, timestamp and n). If a figure is
  missing the app says "no data".

## Setup

Requirements: **Node.js ≥ 24** (developed on 24.15), npm, git.

```bash
git clone TODO(12-dic) && cd solana-launch-survival
npm ci                      # scripts and analysis
(cd web && npm ci)          # web app
cp .env.example .env        # then fill in your own keys; .env is git-ignored
```

`.env` holds `COINGECKO_API_KEY` (CoinGecko Pro API) and `HELIUS_API_KEY` (Solana RPC, only for the on-chain census). Both are needed
only to run the pipeline. The live check also reads `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and `CHECK_ENABLED` (below).
`.env.example` lists these five names, with no values.

**The web app runs without any key.** It reads the generated findings in `data/findings/*.json` (or the folder in `FINDINGS_DIR`);
a missing or invalid file shows as "no data", never as a fallback value (`web/lib/findings.ts`).
TODO(12-dic): `data/findings/` is committed after the final lotes; until then the app shows "no data" everywhere.

```bash
cd web && npm run dev       # http://localhost:3000
```

Only the live "check a token" page (`/check`, `/api/check`) needs more: `COINGECKO_API_KEY`, an Upstash Redis REST store
(`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) and `CHECK_ENABLED=1`. Without them it answers that the live check is
disabled; the rest of the app is unaffected. Design, call budget and key protection: [docs/check-plan.md](docs/check-plan.md).

```bash
# tests (no network)
npm test && npm run typecheck
(cd web && npm test && npm run typecheck)

# web app locally, reading another findings folder
cd web && FINDINGS_DIR=../data/derived/<name> npm run dev
```

**Reproducing the pipeline** (needs the keys). Steps marked 💸 spend calls; each has a `plan` or `--dry-run` that makes none.
The night runbook ([docs/night-runbook.md](docs/night-runbook.md)) has the exact commands we ran.

```bash
# 1. capture: the day's cohort of new pools from megafilter, before it prunes them (💸 run)
node --import tsx scripts/pipeline/capture-cohorts.ts plan <day> <previous cohorts.jsonl,...>
node --import tsx scripts/pipeline/capture-cohorts.ts run  <day> <previous cohorts.jsonl,...>

# 2. census: every new mint on-chain with Helius (💸 run), then its summary (no network)
node --import tsx scripts/rpc/census.ts plan <day> <cohorts.jsonl,...>
node --import tsx scripts/rpc/census.ts run  <day> <cohorts.jsonl,...>
node --import tsx scripts/rpc/census-analyze.ts

# 3. population of a lote (no network), then the download (💸): run-lote.sh repeats the dry-run and aborts if it does not fit
#    the budget, then runs detached and resumes from its checkpoints if relaunched
node --import tsx scripts/pipeline/population.ts --lote <name> --cohort <day> [--cohort <day>]...
scripts/night/run-lote.sh <name> --cohort <day> [--cohort <day>]...
scripts/night/morning-check.sh <name>          # RESULT: OK or RESULT: FALLO (no network)

# 4. derive (no network): series, survival, naive, then signals and chain
node --import tsx scripts/pipeline/derive.ts --lote <name>
node --import tsx scripts/pipeline/derive-signals.ts --lote <name>

# 5. publish (no network): combines the lotes over their joined rows; dry-run by default, --write needs a clean tree
node --import tsx scripts/pipeline/publish.ts --lotes <a,b>
node --import tsx scripts/pipeline/publish.ts --lotes <a,b> --write     # writes data/findings/
```

TODO(12-dic): the lotes and cohorts of the final run.

## What was built during the hackathon

The whole repository was created during the build window (from 1 December 2026): its first commit is `dc48860`, on
**2026-12-02 13:06 −05:00** (`git log --reverse`).
No code was reused from earlier projects: the methodology of a previous project of the author
(solana-rug-radar) is cited where it applies — e.g. "liquidity left in a bonding curve after graduation is not tradable" — but no file
or code from it is in this repository.

## Limitations

- Survival is measured up to **14 days**, not 30: megafilter prunes most pools after about a week, so older cohorts cannot be rebuilt.
- The rule measures **when trading stops, not why**; bot volume counts as activity.
- Tokens launched before the cohorts we follow cannot be studied. Holder concentration at launch is not available backwards.
- pump-fun is studied through a page sample; the other launchpads in full. Their figures are never pooled as if all were samples.
- Censoring depends only on the age at download (not informative). Edge: a death exactly one hour after the censoring point counts,
  while tokens still active are censored one hour earlier (±1 h).
- Horizons are precise to ±1 h (the creation candle's edge).
- More: the "What this study cannot tell you" section of the app's Methodology page. TODO(12-dic): final list after the analysis.

## Repo layout

```
src/survival/     pure functions: death rule, Kaplan-Meier, log-rank, landmark, signals, page bootstrap
src/chain/        ed25519 on-curve test (PDA or wallet), no dependencies
scripts/lib/      budgeted API clients (CoinGecko, Helius) and the ledger
scripts/spike/    day-1 feasibility spike (docs/spike.md)
scripts/pilot/    pilot that fixed the definition of "alive" (docs/pilot.md)
scripts/pipeline/ cohort capture, download pipeline, derive (no network), findings
scripts/rpc/      on-chain census (Helius)
tests/            tests of the survival logic (synthetic cases with known answers) and of the pipeline
web/              Next.js app: pages, /embed/<chart>, /api/check; tests in web/tests
data/raw/         raw API answers and ledgers (large raw data is not committed)
data/findings/    generated findings the app reads
docs/             spike, pilot, plans, FINDINGS (evidence for every figure), STATUS
```
