// @vitest-environment jsdom
// KM horizon table: a point withheld by the minimum at risk says why, from the file's counts ("fewer than <min> at risk (k of n) ·
// d died, c left follow-up before h"), instead of a bare "no data". MIN_AT_RISK itself is not changed: the minimum comes from the file.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { KmView, withheldCell } from "@/components/views";
import { SCHEMAS } from "@/lib/schemas";

afterEach(cleanup);
const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "km.json"), "utf8"));
const sp = (s: string | null | undefined) => (s ?? "").replace(/ /g, " ");
/** The fixture's main-variant horizon cells of the first launchpad, at 7 d and 14 d. */
function cells(km: unknown) {
  const { container } = render(<KmView km={SCHEMAS.km.parse(km)} compact />);
  const row = container.querySelector("table.stackable tbody tr")!;
  const td14 = row.querySelector('td[data-label="14\u00a0d"]')!;
  return { d7: sp(row.querySelector('td[data-label="7\u00a0d"]')!.textContent), d14: sp(td14.textContent),
    d14ci: td14.querySelector(".withheld > .ci") ? sp(td14.querySelector(".withheld > .ci")!.textContent) : null };
}

describe("KM: withheld points", () => {
  it("say how many are at risk out of the tokens in KM, and how many died or left follow-up before the horizon", () => {
    const { d7, d14, d14ci } = cells(raw);
    expect(d14).toBe("< 30 at risk (20 of 900)10 died · 100 left follow-up before 14 d");
    expect(d14ci).toBe("10 died · 100 left follow-up before 14 d"); // the second line, in .ci (display: block)
    expect(d7).toBe("20.0%15.0%–25.0%"); // a published point keeps S and its CI
    expect(d14).not.toContain("no data");
  });
  it("the minimum comes from the file (25 → 25); without it the cell is 'no data'", () => {
    expect(cells({ ...raw, meta: { ...raw.meta, params: { ...raw.meta.params, min_at_risk: 25 } } }).d14).toMatch(/^< 25 at risk/);
    cleanup();
    const { min_at_risk: _m, ...params } = raw.meta.params;
    expect(cells({ ...raw, meta: { ...raw.meta, params } }).d14).toBe("no data");
  });
  it("withheldCell uses the point's own counts and horizon", () => {
    const p = { t_h: 168, horizon_h: 168, S: null, ci_low: null, ci_high: null, n_at_risk: 8, events: 1685, censored: 203, no_data: true };
    const c = withheldCell(p, 1896, 30);
    expect([sp(c.head), sp(c.detail)]).toEqual(["< 30 at risk (8 of 1,896)", "1,685 died · 203 left follow-up before 7 d"]);
    expect(withheldCell(p, 1896, null)).toEqual({ head: "no data", detail: null });
  });
});

describe("KM: sensitivity variants", () => {
  it("the old rule (censored at the last sustained hour) is a non-main variant with its own title, note and out-of-KM column", () => {
    const sens = raw.variants.find((v: any) => !v.main);
    const old = { ...sens, sustain_usd: 10, censoring: "last_sustained_hour", out_of_km: "no info (rule before 13 Dec)",
      note: "censoring at the last sustained hour is informative (censored tokens are the ones that went quiet); the main variant censors every token at download − 48 h" };
    const { container } = render(<KmView km={SCHEMAS.km.parse({ ...raw, variants: [...raw.variants, old] })} />);
    const details = [...container.querySelectorAll("details")].filter((d) => d.querySelector("summary")!.textContent!.startsWith("Sensitivity"));
    expect(details.map((d) => sp(d.querySelector("summary")!.textContent))).toEqual(["Sensitivity: sustained-hour threshold $100",
      "Sensitivity: censoring at the last sustained hour (previous rule)"]);
    expect(sp(details[1]!.querySelector("p.note")!.textContent)).toBe("Censoring at the last sustained hour is informative (censored tokens are the ones that went quiet); the main variant censors every token at download − 48 h.");
    expect(details[0]!.querySelector("p.note")).toBeNull();
    expect([...details[1]!.querySelectorAll("th")].map((t) => sp(t.textContent))).toContain("No info (old rule)");
    expect([...details[0]!.querySelectorAll("th")].map((t) => sp(t.textContent))).toContain("Not followed 48 h"); // 48 from quiet_h
  });
  it("km.json refuses a main variant that censors at the last sustained hour", () => {
    const bad = { ...raw, variants: raw.variants.map((v: any) => (v.main ? { ...v, censoring: "last_sustained_hour" } : v)) };
    expect(SCHEMAS.km.safeParse(bad).success).toBe(false);
  });
});
