import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SCHEMAS, type FindingName } from "@/lib/schemas";

const FIX = path.join(import.meta.dirname, "fixtures");
const load = (n: FindingName) => JSON.parse(fs.readFileSync(path.join(FIX, `${n}.json`), "utf8"));
const clone = <T>(x: T): T => structuredClone(x);

describe("schemas: valid synthetic fixtures pass", () => {
  for (const n of Object.keys(SCHEMAS) as FindingName[])
    it(`${n}.json`, () => {
      const r = SCHEMAS[n].safeParse(load(n));
      expect(r.success, r.success ? "" : r.error.message).toBe(true);
    });
});

describe("schemas: optional signal fields", () => {
  it("a P2 signal with a descriptive 14 d horizon, page bootstrap and pre-test exclusions passes, and they do not count in signals_tested", () => {
    const j = clone(load("signals"));
    j.signals[0].launchpad = "pump-fun";
    j.signals[0].secondary_horizon = { horizon_h: 336, n: 40, precision: 0.5, recall: null, km: { with: 0.4, without: null } };
    j.signals[0].logrank_assumes_independence = true;
    j.signals[0].cluster_bootstrap = { level: 0.99643, B: 4000, seed: 1, diff_S: 0.1, ci_low: -0.05, ci_high: 0.2, excludes_zero: false, invalid_resamples: 3 };
    j.excluded_before_testing = [{ id: "holders", label: "Holder concentration", reason: "not available backwards", datum: "" }];
    const r = SCHEMAS.signals.safeParse(j);
    expect(r.success, r.success ? "" : r.error.message).toBe(true);
  });
});

describe("schemas: invalid files fail", () => {
  const bad: Array<[FindingName, string, (j: any) => void]> = [
    ["km", "meta.query missing", (j) => delete j.meta.query],
    ["km", "meta.n negative", (j) => (j.meta.n = -1)],
    ["km", "S outside its CI", (j) => (j.variants[0].launchpads[0].curve[1].S = 0.99)],
    ["km", "no_data with a value", (j) => (j.variants[0].launchpads[0].curve[5].S = 0.1)],
    ["km", "no main variant", (j) => j.variants.forEach((v: any) => (v.main = false))],
    ["km", "sampled without fraction", (j) => (j.variants[0].launchpads[0].sampling_fraction = null)],
    ["signals", "signals_tested ≠ published signals", (j) => (j.multiple_testing.signals_tested = 2)],
    ["signals", "wrong Bonferroni threshold", (j) => (j.multiple_testing.bonferroni_threshold = 0.05)],
    ["signals", "discarded without reason", (j) => (j.signals[1].discard_reason = null)],
    ["signals", "precision > 1", (j) => (j.signals[0].precision = 1.2)],
    ["signals", "secondary horizon precision > 1", (j) => (j.signals[0].secondary_horizon = { horizon_h: 336, n: 10, precision: 1.5, recall: null, km: { with: null, without: null } })],
    ["signals", "secondary horizon without n", (j) => (j.signals[0].secondary_horizon = { horizon_h: 336, precision: null, recall: null, km: { with: null, without: null } })],
    ["signals", "bootstrap CI inverted", (j) => (j.signals[0].cluster_bootstrap = { level: 0.99, B: 4000, seed: 1, diff_S: 0.1, ci_low: 0.2, ci_high: 0.1, excludes_zero: true, invalid_resamples: 0 })],
    ["signals", "excluded candidate without reason", (j) => (j.excluded_before_testing = [{ id: "x", label: "x", reason: "", datum: "" }])],
    ["naive", "rule without active_now", (j) => delete j.confusion_sets[0].rows[0].active_now],
    ["naive", "revivals missing", (j) => delete j.confusion_sets[0].rows[0].revivals],
    ["naive", "cells do not sum to n", (j) => (j.confusion_sets[0].rows[0].rule.reserve_alive_activity_alive += 1)],
    ["chain", "count above n_mints", (j) => (j.per_launchpad[0].token2022 = 999)],
    ["chain", "wrong kind", (j) => (j.kind = "km")],
  ];
  for (const [n, what, mutate] of bad)
    it(`${n}: ${what}`, () => {
      const j = clone(load(n));
      mutate(j);
      expect(SCHEMAS[n].safeParse(j).success).toBe(false);
    });
});

describe("fixtures are marked synthetic", () => {
  for (const n of Object.keys(SCHEMAS) as FindingName[])
    it(n, () => expect(load(n).meta.synthetic).toBe(true));
});
