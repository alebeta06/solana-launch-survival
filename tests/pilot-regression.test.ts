// Regression: stage 4 (buildSeries) + deathOf on the pilot's raw OHLCV must reproduce docs/pilot.md § Recálculo
// (190 dead, 104 censored at T = h*, 6 no_info) token by token, through lastSustainedCensoring (the rule of its day). data/raw is not in the repo: skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pilotRegression } from "../scripts/pipeline/lib/pilot-regression.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const have = fs.existsSync(path.join(ROOT, "data/raw/pilot/analysis.json")) && fs.existsSync(path.join(ROOT, "data/raw/pilot/death-recompute.json"));

test("pilot regression: series + deathOf = published recompute (190 / 104 / 6, every token identical)", { skip: !have && "data/raw/pilot not present" }, () => {
  const r = pilotRegression(ROOT);
  assert.equal(r.n, 300);
  assert.deepEqual(r.diffs, [], `tokens that change:\n${r.diffs.map((d) => `${d.dex} ${d.mint} ${d.field}: ${JSON.stringify(d.published)} → ${JSON.stringify(d.now)}`).join("\n")}`);
  assert.deepEqual(r.counts, { dead: 190, censored: 104, no_info: 6 });
  // the same 300 under the rule of 13-dic (censored at lastObservedHour − 48): the 190 deaths do not move
  assert.deepEqual(r.counts_admin, { dead: 190, censored: 8, not_followed_48h: 102 });
});
