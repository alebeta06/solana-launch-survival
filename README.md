# Solana Launch Survival

[![Node](https://img.shields.io/badge/node-%E2%89%A524-339933?style=flat&logo=nodedotjs&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-3178C6?style=flat&logo=typescript&logoColor=white)](package.json)
[![Next.js](https://img.shields.io/badge/Next.js-16.5.0-000000?style=flat&logo=nextdotjs&logoColor=white)](web/package.json)
[![Tests](https://img.shields.io/badge/tests-245%20%2B%20194%20passing-brightgreen?style=flat)](tests)
[![Typecheck](https://img.shields.io/badge/typecheck-clean-brightgreen?style=flat)](package.json)
[![Data: CoinGecko API](https://img.shields.io/badge/data-CoinGecko%20API-8DC63F?style=flat)](#how-the-coingecko-api-is-used)
[![Data: Solana mainnet](https://img.shields.io/badge/data-Solana%20mainnet%20%28read--only%2C%20Helius%29-9945FF?style=flat&logo=solana&logoColor=white)](#how-solana-is-used)
[![Demo: live](https://img.shields.io/badge/demo-live-blue?style=flat)](https://solana-launch-survival.vercel.app)
[![Demo: video](https://img.shields.io/badge/demo-video-FF0000?style=flat&logo=youtube&logoColor=white)](https://youtu.be/noBPcxvz4uE)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow?style=flat)](LICENSE)

Independent project; not affiliated with or endorsed by CoinGecko or Superteam.

Working notes in docs/ (spike, pilot, chain, plans, and the evidence log [docs/FINDINGS.md](docs/FINDINGS.md)) are in Spanish; the
key findings are summarized in English below, each with the file it comes from.

A live survival study of tokens launched on six Solana launchpads: what fraction is still traded after 1 h, 6 h, 24 h, 7 d and 14 d,
and which signals visible at launch predict it — measured with right-censoring, never with a naive "% alive".

- **Live app:** https://solana-launch-survival.vercel.app
- **Video (≤ 3 min, audio dubbed from Spanish):** https://youtu.be/noBPcxvz4uE

<p align="center"><a href="https://youtu.be/noBPcxvz4uE"><img src="https://img.youtube.com/vi/noBPcxvz4uE/hqdefault.jpg" alt="Demo video: Solana Launch Survival (≤ 3 min)" width="720"></a></p>
<p align="center"><a href="https://youtu.be/noBPcxvz4uE"><img src="https://img.shields.io/badge/▶_Watch_on_YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="Watch on YouTube"></a></p>

Built for the Long Tail hackathon (CoinGecko × Superteam), track Analytics, Data & Media.

---

## Key findings

Every figure below is read from the generated files in [`data/findings/`](data/findings) (data commit `db9608b`): 67,842 tokens
from 4 cohort captures (2, 4, 7 and 11 Dec 2026; each also takes the younger pools megafilter still listed), downloaded on
11–12 Dec. `tests/readme-figures.test.ts` rebuilds each of these figures from the files and fails if one
does not match.

- **Most launches are dead within the first hour.** Kaplan-Meier survival at 1 h: pump-fun 19.6%, meteora-dbc 24.7%,
  raydium-launchlab 27.7%, letsbonk-fun 17.1%, stonkfun 33.4%, bags-fm 20.4%. At 24 h: 3.8%, 1.7%, 6.5%, 3.2%, 10.5%, 2.0%
  (`km.json`, main variant).
- **At 7 days there is almost nothing left to measure.** S(7 d) is published only where at least 30 tokens are still at risk:
  meteora-dbc 0.4% and stonkfun 1.1%. For the other four launchpads it is "no data" (23, 25, 1 and 7 tokens at risk), and 14 d is
  "no data" everywhere. The app says so instead of extrapolating (`km.json`).
- **"Alive" by reserve is not alive.** pump-fun, batch 1: **9,379 of 9,548** tokens look "alive" because their bonding curve still has
  reserve (> $0), while **15** are alive by our rule and 70 traded in the last 48 h. meteora-dbc with the destination pool counted:
  11,641 of 11,641 "alive" at > $0 (`naive.json`).
- **The long tail of megafilter is not the cohort.** For the same 24 h creation window, megafilter lists 39,509 pump-fun pools at
  1 day old and 216 at 30 days old. A "30-day survival" computed on that tail measures what the API keeps (`naive.json`,
  `megafilter_by_age`).
- **7 of 12 signals pass** the Bonferroni-corrected test (m = 12, threshold 0.004167); the other 5 are published as discarded
  with their figures. First-hour volume above the launchpad median goes with higher survival to 7 d in pump-fun, raydium-launchlab,
  letsbonk-fun and stonkfun, and with lower survival in meteora-dbc (where the two curves cross at +37 h). A Token-2022 mint goes with lower survival at 1 h in
  meteora-dbc (23.6% vs 32.9%), and a transfer fee with higher survival in stonkfun (35.5% vs 25.0%). In pump-fun, Token-2022 has a
  log-rank p below 0.0001 but is discarded: its page-bootstrap interval includes 0 (`signals.json`).
- **On-chain census: 68,613 mints.** Mint or freeze authority still active in 19 (all meteora-dbc); a Token-2022 transfer fee
  above 0 in 6,293 (stonkfun: 5,539 of 6,937); a transfer hook in 186 (all meteora-dbc). On 120 tokens where the chain shows mint
  and freeze revoked, CoinGecko's token info answers `null` for 41 (`chain.json`).

**Method correction (13 Dec):** censoring moved from the last sustained hour to each token's download − 48 h, so it no longer depends
on the token's activity; no signal status changed ([docs/FINDINGS.md § C1](docs/FINDINGS.md#c1--corrección-de-método-13-dic-censura-administrativa-en-c--descarga--48-h)).

*Data provided by [CoinGecko](https://www.coingecko.com/en/api?utm_source=solana-launch-survival&utm_medium=referral) /
[GeckoTerminal](https://www.geckoterminal.com/?utm_source=solana-launch-survival&utm_medium=referral) (the on-chain census and
the 120-token contrast: Solana RPC via Helius).*

## The question, and why the obvious way gets it wrong

*How many tokens from each launchpad survive, and can you tell at launch which ones will?*

The obvious way to answer it gives the wrong number, for three reasons this project measures instead of assuming:

1. **"Alive" by reserve is not alive.** A pool's `reserve_in_usd` measures what is left in it, not whether anyone trades the token.
   A dead bonding curve keeps roughly the reserve of a new one. We define "alive" by sustained trading activity and publish both
   definitions side by side, on the same tokens, with "active now" and revivals next to them.
   Result: in batch 1, 9,379 of 9,548 pump-fun tokens look "alive" by curve reserve; 15 are alive by the rule (`naive.json`).
2. **The long tail of megafilter is not the cohort.** `onchain/pools/megafilter` stops listing most pools after about a week. What it
   still lists at 30 days is what the API keeps, not what was launched: a study built on that tail sees a tiny, selected remainder.
   In that tail, revivals are far more frequent than in the cohorts we follow from birth, even with the observation time matched;
   selection by megafilter fits that, but an effect of the launch period cannot be ruled out ([docs/FINDINGS.md](docs/FINDINGS.md) F2, F4).
   That is why there is no "30-day survival" here: it cannot be measured honestly, and the app says so.
   Result: from one 24 h creation window, 39,509 pump-fun pools listed at 1 day, 4,553 at 7 days, 559 at 14 days and 216 at 30 days
   (`naive.json`, `megafilter_by_age`).
3. **Young tokens are censored, not dead or alive.** A token launched 5 days ago cannot count as dead or alive at 7 days. We use
   Kaplan-Meier with right-censoring.

*Data provided by [CoinGecko](https://www.coingecko.com/en/api?utm_source=solana-launch-survival&utm_medium=referral) /
[GeckoTerminal](https://www.geckoterminal.com/?utm_source=solana-launch-survival&utm_medium=referral).*

## Screenshots

At 1280 px, from the local app reading `data/findings/` (`db9608b`).

| Overview | Survival curves by launchpad |
|---|---|
| ![Overview: share dead within the first hour, by launchpad](docs/screenshots/overview.png) | ![Launchpads: Kaplan-Meier curves with confidence bands](docs/screenshots/launchpads.png) |
| **Signals, P2 (with the descriptive 24 h column)** | **Obvious vs correct** |
| ![Signals P2: S with and without the signal, effect, tests](docs/screenshots/signals-p2.png) | ![Obvious vs correct: "alive" by reserve vs actually active](docs/screenshots/obvious-vs-correct.png) |

*Data provided by [CoinGecko](https://www.coingecko.com/en/api?utm_source=solana-launch-survival&utm_medium=referral) /
[GeckoTerminal](https://www.geckoterminal.com/?utm_source=solana-launch-survival&utm_medium=referral).*

## How the CoinGecko API is used

All on-chain market data comes from the CoinGecko API (GeckoTerminal on-chain endpoints, Pro base URL), authenticated with the
`x-cg-pro-api-key` header (the key never goes in a URL, a log or a raw file).

Calls are counted from the append-only ledgers by `scripts/pipeline/calls-summary.ts` into
[`data/findings/calls.json`](data/findings/calls.json). One ledger line is one attempt, so retries and failed attempts are included.
The ledgers record the request path, so they tell the endpoints apart. The figures cover both the feasibility spike and the
pipeline: **180,934 CoinGecko attempts**, 180,721 of them answered 200.

| Endpoint | What for | Attempts |
|---|---|---|
| `GET /onchain/pools/megafilter?networks=solana&dexes=<launchpad>&sort=pool_created_at_desc` | Capture each day's cohort of new pools (addresses) **before** megafilter prunes them; pump-fun by a random sample of pages, the other launchpads in full | 3,914 |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | `launchpad_details` (graduated, `completed_at`, destination pool) — the only graduation criterion we use — and `reserve_in_usd` for the "obvious way" | 2,442 |
| `GET /onchain/networks/solana/tokens/{mint}/pools?include_inactive_source=true` | Every other pool where the token is the base, so its volume counts too. `include_inactive_source` because the pools of dead tokens are exactly the ones we need | 68,375 |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?limit=1000` | Hourly volume series from creation: the input of the "alive" rule | 105,823 |
| `GET /onchain/networks/solana/tokens/{mint}/info` | CoinGecko's `mint_authority` and `freeze_authority`, contrasted with the chain on a 120-token sample ([docs/spike.md](docs/spike.md) § f, F1). Its fields are not used as signals: they are read days after creation (leakage) | 155 |
| `GET /key` | Monthly calls used and remaining, read before spending (`scripts/spike-key.ts`) | 5 |

Used only in the feasibility spike ([docs/spike.md](docs/spike.md)): `tokens/{mint}/holders_chart` 60, `pools/{pool}/ohlcv/day` 55,
`pools/{pool}` 37, `tokens/{mint}/top_holders` 30, `new_pools` 27, `tokens/multi/{mints}` 9, `dexes` 2 (also in `calls.json`).
The live "check a token" page keeps its own budget in its store; its calls are not in these ledgers.

- **Authentication.** Only through the `x-cg-pro-api-key` header (`scripts/lib/cg.ts`, `web/lib/server/coingecko.ts`); the key is never
  put in a URL and is redacted from everything written to disk.
- **Budget and ledger.** Every request goes through a client with a rate limiter (450 RPM, under the plan's 500), retries with backoff,
  and an append-only ledger per scope (`data/raw/<scope>/ledger.jsonl`, one line per attempt, retries included). Each scope has a hard
  cap and per-question sub-budgets (`scripts/lib/cg.ts`, `scripts/lib/budget.ts`); a request that would cross them is refused before it
  is sent.
- **Attribution.** CoinGecko data is attributed right next to each block of data that shows it, following CoinGecko's official
  attribution guide (`web/components/common.tsx`, checked by `web/tests/attribution.test.tsx`).
- **Traps we measured, so a reader does not fall into them:**
  - Megafilter prunes: most pools stop being listed after about 7 days, so cohorts must be captured forward, not reconstructed backwards
    ([docs/spike.md](docs/spike.md) § b).
  - We once saw a candle appear ~7 days after its hour ([docs/spike.md](docs/spike.md) § c). Re-reading 40 pools until they were
    7–8.7 days old found no retroactive, changed or missing candle (0 of 40; at most ~7.5% of pools at 95%,
    [docs/spike.md](docs/spike.md) § h). Series are still downloaded as late as the deadline allows.
  - `reserve_in_usd` can be impossible: a destination pool reported **$26,814,112,304** of reserve with an fdv of $0.41 and no volume;
    13 tokens have a reserve above $10 million. Values are used as returned, never corrected ([docs/FINDINGS.md](docs/FINDINGS.md) F2).
  - `is_honeypot` is `"unknown"` for all 120 tokens of the token-info sample: it cannot be a signal ([docs/spike.md](docs/spike.md) § f).
  - `tokens/multi?include=top_pools` returns a single pool per token. That is what the docs describe ("the most liquid pool"), not a bug,
    but the plural invites using it as the token's list of pools, which loses the volume of the others. We use `tokens/{mint}/pools`
    ([docs/FINDINGS.md](docs/FINDINGS.md) F3).
  - "Has a pool on another dex" is not graduation: it gives false positives. We use `launchpad_details` ([docs/spike.md](docs/spike.md) § e).

## How Solana is used

- **Tokens from six Solana launchpads:** pump-fun, meteora-dbc, raydium-launchlab, letsbonk-fun, bags-fm and stonkfun.
- **On-chain census with the Solana RPC (Helius).** For every mint in the captured cohorts, `getMultipleAccounts` with
  `encoding: "jsonParsed"`, 100 accounts per call, checked position by position (a missing account comes back as `null` in its slot)
  (`scripts/rpc/census.ts`). It reads the mint account: SPL Token or Token-2022, mint and freeze authority, and the Token-2022
  extensions that give powers beyond them — `transferFeeConfig`, `transferHook`, `permanentDelegate`, `mintCloseAuthority`,
  `defaultAccountState` (`scripts/rpc/lib/census-lib.ts`, `scripts/rpc/census-analyze.ts`;
  [docs/chain.md](docs/chain.md), [docs/FINDINGS.md](docs/FINDINGS.md) F1).
  Figures (`chain.json`): **68,613 mints**, 56,172 on Token-2022; transfer fee above 0 in 6,293, transfer hook in 186, mint or freeze
  authority active in 19, and `permanentDelegate`, `mintCloseAuthority` and `defaultAccountState` in 0. Helius calls: **689**
  (688 `getMultipleAccounts`, 1 `getAccountInfo`; `calls.json`; the Helius ledger records the JSON-RPC method).
- **Who holds those powers: PDA or wallet.** The transfer-fee config and withdraw authorities and the transfer-hook authority are
  classified as `pda` (off the ed25519 curve: no private key exists) or `wallet` (on the curve), with the same point-decompression
  test as `PublicKey.isOnCurve`, written with BigInt and no dependencies (`src/chain/ed25519.ts`). Per-launchpad results:
  [docs/FINDINGS.md](docs/FINDINGS.md) F1.
- **Contrast with CoinGecko's token info (F1).** The token info has no field for transfer fees, extensions or hooks; of the
  authorities it gives only `mint_authority` and `freeze_authority`. Those two are compared with the chain on the 120-token sample of
  the spike: the chain shows both revoked in **120 of 120**; CoinGecko answers `null` for **41 of 120** (`chain.json`, `contrast_b`).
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
  P1 (surviving the first hour) with only what is known at creation; P2 (among tokens alive at +1 h, reaching 7 d) with a
  **landmark** at +1 h (`src/survival/landmark.ts`) and first-hour signals. 14 d and 24 h after the landmark are descriptive only.
- **Per signal, never averaged:** S with and without the signal, direction of the effect, precision, recall, n and period, plus a
  log-rank test with **Bonferroni** correction over the m = 12 signals tested (`src/survival/signals.ts`, `src/survival/logrank.ts`).
  Signals that predict nothing are published as discarded.
- **pump-fun is a sample of megafilter pages**, so its confidence intervals and signal decisions use a **bootstrap that resamples whole
  pages** (`src/survival/bootstrap.ts`), not formulas that assume independent tokens.
- **Every figure comes from a generated file** (`data/findings/*.json`, with its query, parameters, timestamp and n). If a figure is
  missing the app says "no data".

## Setup

Requirements: **Node.js ≥ 24** (developed on 24.15), npm, git.

```bash
git clone https://github.com/alebeta06/solana-launch-survival.git && cd solana-launch-survival
npm ci                      # scripts and analysis
(cd web && npm ci)          # web app
```

**Environment variables.** Never commit a filled-in copy: every `.env*` except `.env.example` is git-ignored.

| Where | Copy | Variables read by the code |
|---|---|---|
| Pipeline (`scripts/`, `src/`) | `cp .env.example .env` (repo root) | `COINGECKO_API_KEY` (CoinGecko Pro API) and `HELIUS_API_KEY` (Solana RPC, only for the on-chain census). Loaded with dotenv into a private object (`scripts/lib/cg.ts`, `scripts/lib/helius.ts`), never into `process.env`. |
| Web app (`web/`) | `cp web/.env.example web/.env.local` | None for the pages. Only the live check (`/check`, `/api/check`) reads `CHECK_ENABLED` (`1` to turn it on), `COINGECKO_API_KEY` and an Upstash Redis REST store: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`, the names the Vercel Marketplace integration sets). Optional: `FINDINGS_DIR`, another findings folder. |
| Vercel | — | **None** while `/check` is disabled. To enable it: `CHECK_ENABLED=1`, `COINGECKO_API_KEY` and the two Upstash variables. |

The `.env.example` files hold variable names only, never values. Debug-only, never needed: `SPIKE_QUESTION` (one spike script) and the `NIGHT_*` test hooks of
`scripts/night/`.

**The web app runs without any key.** It reads the committed findings in `data/findings/*.json` (or the folder in `FINDINGS_DIR`):
the dataset downloaded on 11–12 Dec 2026, with each batch's download time shown next to its data. A missing or invalid file shows as
"no data", never as a fallback value (`web/lib/findings.ts`).

```bash
cd web && npm run dev       # http://localhost:3000
```

Without the live-check variables, `/check` answers that the live check is disabled; the rest of the app is unaffected. Design, call
budget and key protection: [docs/check-plan.md](docs/check-plan.md).

```bash
# tests (no network)
npm test && npm run typecheck
(cd web && npm test && npm run typecheck)

# web app locally, reading another findings folder
cd web && FINDINGS_DIR=../data/derived/<name> npm run dev
```

**Reproducing the pipeline** (needs the keys). Steps marked 💸 spend calls; each has a `plan` or `--dry-run` that makes none.
Everything else runs without network. The night runbook ([docs/night-runbook.md](docs/night-runbook.md)) has the exact commands we ran.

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
node --import tsx scripts/pipeline/calls-summary.ts --write              # data/findings/calls.json from the ledgers
```

The final run (`km.json`, `meta.params.lotes`): **batch 1** = cohort 2026-12-02, 28,470 tokens, downloaded 11 Dec;
**batch 2** = cohorts 2026-12-04, 2026-12-07 and 2026-12-11, 39,372 tokens, downloaded 12 Dec. Published with
`publish.ts --lotes 1,2 --write`.

## What was built during the hackathon

The whole repository was created during the build window (from 1 December 2026): its first commit is `dc48860`, on
**2026-12-02 13:06 −05:00** (`git log --reverse`), and every file in it was added after that. From the history:

- **2 Dec:** project bootstrap with a secret-scanning pre-commit hook (gitleaks); budgeted CoinGecko client with its ledger; the
  feasibility spike (`scripts/spike/`).
- **3 Dec:** the pilot that fixed the definition of "alive" (`scripts/pilot/`) and the death rule as a pure function
  (`src/survival/death.ts`).
- **4 Dec:** cohort capture and the download pipeline (`scripts/pipeline/`), the Helius RPC client (`scripts/rpc/`), Kaplan-Meier.
- **5 Dec:** the Next.js web app (`web/`).
- **6–7 Dec:** derive, signals, page bootstrap, the on-chain census library and the ed25519 test (`src/chain/`), `publish.ts`.
- **8 Dec:** the unattended runner for the long downloads (`scripts/night/`).
- **11–12 Dec:** the final downloads (batches 1 and 2); `data/findings/` published for the first time (`d7bb249`).
- **13 Dec:** method correction (administrative censoring), review of the web, the descriptive 24 h horizon, this README.

No code was reused from earlier projects. The feasibility spike (2 Dec) took 17 meteora-dbc tokens (34 pools) from the public demo
recording of the author's earlier project [solana-rug-radar](https://github.com/alebeta06/solana-rug-radar) (MIT;
`samples/demo-20260926.jsonl.gz`) as a set of pools known to be dead, to test whether dead pools still answer. The recording is not
in this repository, and no published figure (km, naive, signals, chain) uses those tokens. The method lesson "liquidity left in a
curve after graduation is not tradable" also comes from that project.

## Limitations

From the "What this study cannot tell you" section of the app's Methodology page:

- **Why a token dies:** we measure when trading stops, not the cause.
- **Anything about tokens launched before the cohorts we follow:** they cannot be reconstructed backwards. Survival is measured up to
  **14 days**, not 30: megafilter prunes most pools after about a week.
- **Holder concentration at launch:** CoinGecko does not provide it backwards.
- **Whether volume is organic:** bot volume counts as activity.
- **pump-fun is studied through a sample; the other launchpads in full.** Their figures are never pooled as if all were samples.
- **The pump-fun sample was drawn by pages** (blocks of consecutive pools), so its confidence intervals come from a bootstrap that
  resamples whole pages, not from the usual formula, which would make them too narrow.
- **Signals in the pump-fun sample:** the log-rank test assumes independent tokens, which a page sample is not, so a signal is kept only
  if a bootstrap that resamples whole pages gives an interval for the survival difference (with minus without) that excludes zero, at
  the Bonferroni-adjusted level.
- **Where the usual confidence interval is undefined** (no death yet, or every token dead), the interval is the exact binomial one on
  the tokens still at risk.
- **A few pump-fun pages of the first capture were dropped for low density;** the sampling fraction counts only the pages kept. This
  may bias that capture slightly.
- **Censoring depends only on the age at download, so it is not informative.** Its edge: a token that dies exactly one hour after its
  censoring point counts as a death, while tokens still active are censored one hour earlier.
- **Horizons are precise to ±1 h** (the edge of the creation candle).
- **Signal effects are not stable across weekly cohorts:** the published decision is the one on all batches together; the Methodology
  page shows every pair by batch.

## Repo layout

```
src/survival/     pure functions: death rule, Kaplan-Meier, log-rank, landmark, signals, page bootstrap
src/chain/        ed25519 on-curve test (PDA or wallet), no dependencies
scripts/lib/      budgeted API clients (CoinGecko, Helius) and the ledger
scripts/spike/    day-1 feasibility spike (docs/spike.md)
scripts/pilot/    pilot that fixed the definition of "alive" (docs/pilot.md)
scripts/pipeline/ cohort capture, download pipeline, derive (no network), findings, calls summary
scripts/rpc/      on-chain census (Helius)
tests/            tests of the survival logic (synthetic cases with known answers), the pipeline and the README figures
web/              Next.js app: pages, /embed/<chart>, /api/check; tests in web/tests
data/raw/         raw API answers and ledgers (not committed)
data/findings/    generated findings the app reads
docs/             spike, pilot, plans, FINDINGS (evidence for every figure), STATUS, screenshots
```

License: MIT
