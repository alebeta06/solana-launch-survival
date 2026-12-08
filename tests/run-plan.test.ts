// run.ts --dry-run --check-budget: the machine-readable plan used by scripts/night/run-lote.sh (no network, no ledger read).
import { test } from "node:test";
import assert from "node:assert/strict";
import { planJson, type Scenario } from "../scripts/pipeline/run.js";
import { PIPELINE_SCOPE } from "../scripts/lib/cg.js";

test("planJson: worst scenario, per sub-budget and in total; does not fit when one sub-budget is short", () => {
  const calls = (o: number) => ({ graduation: { known: 1, estimated: 0 }, tokenpools: { known: 2, estimated: 0 }, ohlcv: { known: 3, estimated: o }, tokeninfo: { known: 0, estimated: 0 } });
  const sc = (o: number): Scenario => ({ label: `o ${o}`, plan: { tokens: 1, blocks: 1, calls: calls(o), total: 6 + o } as unknown as Scenario["plan"] });
  const fits = planJson([sc(0), sc(1.5)], { total: 0, by: {} });
  assert.equal(fits.scenario, "o 1.5");
  assert.equal(fits.by.ohlcv!.pending, 5);
  assert.equal(fits.fits, true);
  const short = planJson([sc(0)], { total: 10, by: { ohlcv: PIPELINE_SCOPE.subBudgets.ohlcv! - 2 } });
  assert.equal(short.by.ohlcv!.fits, false);
  assert.equal(short.fits, false);
});
