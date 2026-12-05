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
