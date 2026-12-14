// Every figure the README quotes is rebuilt here from data/findings/*.json; if the README and the files disagree, this fails.
// The README's whitespace (line breaks inside a sentence) is collapsed before matching.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8").replace(/\s+/g, " ");
const load = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, "data/findings", f), "utf8"));
const km = load("km.json"), naive = load("naive.json"), signals = load("signals.json"), chain = load("chain.json"), calls = load("calls.json");

const n = (x: number) => new Intl.NumberFormat("en-US").format(x);
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const has = (s: string) => assert.ok(readme.includes(s), `README lacks: ${s}`);
const LPS = ["pump-fun", "meteora-dbc", "raydium-launchlab", "letsbonk-fun", "stonkfun", "bags-fm"];

type H = { horizon_h: number; S: number | null; no_data: boolean; n_at_risk: number };
const main = km.variants.find((v: { main: boolean }) => v.main);
const lp = (name: string) => main.launchpads.find((l: { launchpad: string }) => l.launchpad === name);
const at = (name: string, h: number): H => lp(name).horizons.find((x: H) => x.horizon_h === h);

test("README: Kaplan-Meier at 1 h, 24 h, 7 d and 14 d (km.json, main variant)", () => {
  has(`Kaplan-Meier survival at 1 h: ${LPS.map((l) => `${l} ${pct(at(l, 1).S!)}`).join(", ")}.`);
  has(`At 24 h: ${LPS.map((l) => pct(at(l, 24).S!)).join(", ")}`);
  const pub = LPS.filter((l) => !at(l, 168).no_data), withheld = LPS.filter((l) => at(l, 168).no_data);
  assert.deepEqual(pub, ["meteora-dbc", "stonkfun"]);
  has(`meteora-dbc ${pct(at("meteora-dbc", 168).S!)} and stonkfun ${pct(at("stonkfun", 168).S!)}`);
  const k = withheld.map((l) => n(at(l, 168).n_at_risk));
  has(`(${k.slice(0, -1).join(", ")} and ${k.at(-1)} tokens at risk)`);
  for (const l of LPS) assert.equal(at(l, 336).no_data, true, `14 d of ${l}`);
  has(`${n(km.meta.n)} tokens`);
  const lotes = km.meta.params.lotes as { lote: string; n: number; cohorts: string[] }[];
  has(`**batch 1** = cohort ${lotes[0]!.cohorts.join(", ")}, ${n(lotes[0]!.n)} tokens`);
  has(`**batch 2** = cohorts ${lotes[1]!.cohorts.slice(0, -1).join(", ")} and ${lotes[1]!.cohorts.at(-1)}, ${n(lotes[1]!.n)} tokens`);
});

test("README: obvious vs correct and megafilter by age (naive.json)", () => {
  type C = Record<string, number>;
  const res = (c: C) => c.reserve_alive_activity_alive! + c.reserve_alive_activity_dead!;
  const act = (c: C) => c.reserve_alive_activity_alive! + c.reserve_dead_activity_alive!;
  const row = (lote: string, reserve: string, launchpad: string, th: number) => naive.confusion_sets
    .find((s: { lote: string; reserve: string }) => s.lote === lote && s.reserve === reserve).rows
    .find((r: { launchpad: string; reserve_threshold_usd: number }) => r.launchpad === launchpad && r.reserve_threshold_usd === th);
  const pf = row("1", "curve", "pump-fun", 0);
  has(`**${n(res(pf.rule))} of ${n(pf.n)}** tokens look "alive"`);
  has(`while **${n(act(pf.rule))}** are alive by our rule and ${n(act(pf.active_now))} traded in the last 48 h`);
  has(`${n(res(pf.rule))} of ${n(pf.n)} pump-fun tokens look "alive" by curve reserve; ${n(act(pf.rule))} are alive by the rule`);
  const md = row("1", "curve+destination", "meteora-dbc", 0);
  has(`${n(res(md.rule))} of ${n(md.n)} "alive" at > $0`);
  const mf = (d: number) => naive.megafilter_by_age.find((r: { dex: string; age_d: number }) => r.dex === "pump-fun" && r.age_d === d).n;
  has(`megafilter lists ${n(mf(1))} pump-fun pools at 1 day old and ${n(mf(30))} at 30 days old`);
  has(`${n(mf(1))} pump-fun pools listed at 1 day, ${n(mf(7))} at 7 days, ${n(mf(14))} at 14 days and ${n(mf(30))} at 30 days`);
});

test("README: signals (signals.json)", () => {
  type S = { id: string; status: string; launchpad: string; km: { with: number; without: number }; effect: { direction: string; crosses?: { first_h: number } | null }; logrank: { p: number } };
  const all = signals.signals as S[], by = (id: string) => all.find((s) => s.id === id)!;
  const kept = all.filter((s) => s.status === "kept");
  has(`**${kept.length} of ${signals.multiple_testing.signals_tested} signals pass**`);
  has(`m = ${signals.multiple_testing.signals_tested}, threshold ${signals.multiple_testing.bonferroni_threshold.toFixed(6)}`);
  has(`the other ${all.length - kept.length} are published as discarded`);
  const vol = kept.filter((s) => s.id.startsWith("vol_h0_high@"));
  const up = vol.filter((s) => s.effect.direction === "higher").map((s) => s.launchpad), down = vol.filter((s) => s.effect.direction === "lower").map((s) => s.launchpad);
  has(`higher survival to 7 d in ${up.slice(0, -1).join(", ")} and ${up.at(-1)}, and with lower survival in ${down.join(", ")} (where the two curves cross at +${by("vol_h0_high@meteora-dbc").effect.crosses!.first_h} h)`);
  const t = by("token2022@meteora-dbc"), f = by("transfer_fee@stonkfun");
  assert.equal(t.status, "kept"); assert.equal(t.effect.direction, "lower"); assert.equal(f.status, "kept"); assert.equal(f.effect.direction, "higher");
  has(`meteora-dbc (${pct(t.km.with)} vs ${pct(t.km.without)})`);
  has(`stonkfun (${pct(f.km.with)} vs ${pct(f.km.without)})`);
  const pf = by("token2022@pump-fun");
  assert.equal(pf.status, "discarded"); assert.ok(pf.logrank.p < 1e-4);
  has("log-rank p below 0.0001 but is discarded");
});

test("README: on-chain census and contrast (chain.json)", () => {
  type L = Record<string, number> & { launchpad: string };
  const sum = (k: string) => (chain.per_launchpad as L[]).reduce((s, l) => s + l[k]!, 0);
  const lp = (name: string) => (chain.per_launchpad as L[]).find((l) => l.launchpad === name)!;
  has(`**${n(chain.meta.n)} mints**, ${n(sum("token2022"))} on Token-2022; transfer fee above 0 in ${n(sum("transfer_fee_gt0"))}, transfer hook in ${n(sum("transfer_hook"))}, mint or freeze authority active in ${n(sum("mint_or_freeze_active"))}`);
  for (const k of ["permanent_delegate", "mint_close_authority", "default_account_state"]) assert.equal(sum(k), 0, k);
  has(`On-chain census: ${n(chain.meta.n)} mints.** Mint or freeze authority still active in ${n(sum("mint_or_freeze_active"))} (all meteora-dbc)`);
  assert.equal(lp("meteora-dbc").mint_or_freeze_active, sum("mint_or_freeze_active"));
  assert.equal(lp("meteora-dbc").transfer_hook, sum("transfer_hook"));
  has(`(stonkfun: ${n(lp("stonkfun").transfer_fee_gt0!)} of ${n(lp("stonkfun").n_mints!)})`);
  const b = chain.contrast_b;
  has(`On ${b.n} tokens where the chain shows mint and freeze revoked, CoinGecko's token info answers \`null\` for ${b.coingecko_null}`);
  assert.equal(b.revoked_onchain, b.n);
  has(`**${b.revoked_onchain} of ${b.n}**; CoinGecko answers \`null\` for **${b.coingecko_null} of ${b.n}**`);
});

test("README: calls spent (calls.json)", () => {
  const cg = calls.providers.coingecko, he = calls.providers.helius, e = cg.by_endpoint as Record<string, number>;
  has(`**${n(cg.attempts)} CoinGecko attempts**, ${n(cg.ok_200)} of them answered 200`);
  const rows: [string, string][] = [["/onchain/pools/megafilter", "megafilter?networks=solana"], ["/onchain/networks/solana/pools/multi/{pools}", "pools/multi/{addresses}"],
    ["/onchain/networks/solana/tokens/{mint}/pools", "tokens/{mint}/pools?include_inactive_source=true"], ["/onchain/networks/solana/pools/{pool}/ohlcv/hour", "ohlcv/hour?limit=1000"],
    ["/onchain/networks/solana/tokens/{mint}/info", "tokens/{mint}/info"], ["/key", "GET /key"]];
  const lines = fs.readFileSync(path.join(ROOT, "README.md"), "utf8").split("\n");
  for (const [k, marker] of rows) {
    const line = lines.find((l) => l.startsWith("| `GET ") && l.includes(marker));
    assert.ok(line, marker);
    assert.ok(line.trimEnd().endsWith(`| ${n(e[k]!)} |`), `${marker}: ${n(e[k]!)}`);
  }
  const spikeOnly: [string, string][] = [["tokens/{mint}/holders_chart", "/onchain/networks/solana/tokens/{mint}/holders_chart"], ["pools/{pool}/ohlcv/day", "/onchain/networks/solana/pools/{pool}/ohlcv/day"],
    ["pools/{pool}", "/onchain/networks/solana/pools/{pool}"], ["tokens/{mint}/top_holders", "/onchain/networks/solana/tokens/{mint}/top_holders"],
    ["new_pools", "/onchain/networks/solana/new_pools"], ["tokens/multi/{mints}", "/onchain/networks/solana/tokens/multi/{mints}"], ["dexes", "/onchain/networks/solana/dexes"]];
  has(spikeOnly.map(([label, k]) => `\`${label}\` ${n(e[k]!)}`).join(", "));
  // every endpoint of the file is quoted (table + spike-only line)
  assert.equal(rows.length + spikeOnly.length, Object.keys(e).length);
  has(`Helius calls: **${n(he.attempts)}** (${n(he.by_endpoint.getMultipleAccounts)} \`getMultipleAccounts\`, ${n(he.by_endpoint.getAccountInfo)} \`getAccountInfo\``);
});
