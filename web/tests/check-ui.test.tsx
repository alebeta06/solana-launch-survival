// @vitest-environment jsdom
// The /check result view: every state of the answer, in English, figures only from the answer.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { CheckResult } from "@/components/CheckResult";
import { ATTRIBUTION } from "@/lib/server/check";

afterEach(cleanup);
const base = { mint: "M", fetched_at: "2026-12-06T12:00:00.000Z", calls: 3, attribution: ATTRIBUTION, cached: false };
const ok = (over: Record<string, unknown>) => ({ ...base, kind: "ok", launchpad: "pump-fun", pool_created_at: "2026-12-01T00:00:00Z", age_h: 120,
  graduated: false, completed_at: null, destination: null, extra_pools: [], pools_without_candles: [],
  sustained: { count: 3, first: 0, last: 7, hours: [0, 5, 7] }, active_now: false, last_observed_hour: 119,
  reserve: { curve_usd: 1500, destination_usd: null, total_usd: 1500, alive_by_activity: false,
    alive_by_reserve: [{ threshold_usd: 0, alive: true }, { threshold_usd: 100, alive: true }, { threshold_usd: 1000, alive: true }] },
  position: { available: true, launchpad: "pump-fun", at_h: 8, S: 0.123, ci_low: 0.1, ci_high: 0.15, n_at_risk: 812, no_data: false,
    beyond_published: false, km_generated_at: "2026-12-06T00:00:00Z", test_sample: false, min_at_risk: 30 }, ...over });
const text = (http: number, body: unknown) => render(<CheckResult http={http} body={body} />).container.textContent ?? "";

describe("CheckResult", () => {
  it("dead: hour T and h*, active now, reserve vs activity at the three thresholds, position, source", () => {
    const t = text(200, ok({ status: { value: "dead", withheld_reasons: [], T: 8, h_star: 7, revivals: 0 } }));
    expect(t).toContain("Dead at hour 8: its last sustained hour was 7");
    expect(t).toContain("Active now (a sustained hour in the last 48 observed hours): no");
    expect(t).toContain("Sustained hours: 3 (first 0, last 7)");
    for (const x of ["> $0", "≥ $100", "≥ $1,000", "now: $1,500"]) expect(t).toContain(x);
    expect(t).toContain("12.3% lived longer than this one (8\u00a0h) (95% CI 10.0%–15.0%, 812 at risk)");
    expect(t).toContain("GeckoTerminal");
    expect(t).toContain("3 API calls");
  });
  it("censored: 'alive (censored)', position as 'still alive at'", () => {
    const t = text(200, ok({ active_now: true, status: { value: "censored", withheld_reasons: [], T: 100, h_star: 148, revivals: 0 } }));
    expect(t).toContain("Alive (censored): followed through 100\u00a0h (its download − 48 h)");
    expect(t).toContain("were still alive at 8\u00a0h");
    expect(t).toContain("last 48 observed hours): yes");
  });
  it("withheld status: says why; no position", () => {
    const t = text(200, ok({ sustained: null, active_now: true, position: { available: false, reason: "no status" },
      status: { value: null, withheld_reasons: ["older than 1,000 h: the rule needs the full hourly history since creation"], T: null, h_star: null, revivals: null } }));
    expect(t).toContain("Not computed: older than 1,000 h");
    expect(t).toContain("Position on the curve: no data (no status)");
  });
  it("not followed 48 h, no km.json, test-sample curve and beyond the horizons", () => {
    const nf = text(200, ok({ status: { value: "not_followed_48h", withheld_reasons: [], T: null, h_star: -1, revivals: 0 },
      position: { available: false, reason: "no survival curves published yet" } }));
    expect(nf).toContain("no data (no survival curves published yet)");
    expect(nf).toContain("Not followed 48 h yet: fewer than 48 h observed");
    const pos = (ok({}) as any).position;
    expect(text(200, ok({ status: { value: "dead", withheld_reasons: [], T: 8, h_star: 7, revivals: 0 }, position: { ...pos, test_sample: true } })))
      .toContain("Curve from the test sample, not the study.");
    expect(text(200, ok({ status: { value: "censored", withheld_reasons: [], T: 500, h_star: 500, revivals: 0 }, position: { ...pos, beyond_published: true, at_h: 500 } })))
      .toContain("beyond the published horizons");
  });
  it("no pools, not a launchpad, and errors", () => {
    expect(text(200, { ...base, kind: "no_pools" })).toContain("CoinGecko has no pools for this mint on Solana.");
    expect(text(200, { ...base, kind: "not_launchpad", dexes: ["orca", "raydium"] })).toContain("Its pools are on: orca, raydium.");
    expect(text(503, { error: "disabled", message: "The live check is disabled." })).toBe("The live check is disabled.");
  });
  it("exactly one .attribution, inside the result's data block (the footer no longer carries one)", () => {
    const { container } = render(<CheckResult http={200} body={ok({ status: { value: "dead", withheld_reasons: [], T: 8, h_star: 7, revivals: 0 } })} />);
    expect(container.querySelectorAll(".attribution").length).toBe(1);
    expect(container.querySelector(".data-block .attribution")).not.toBeNull();
  });
  it("no-data position: the minimum at risk comes from km.json (min_at_risk), 'no data' when the file lacks it", () => {
    const pos = (ok({}) as any).position;
    const st = { status: { value: "censored", withheld_reasons: [], T: 200, h_star: 260, revivals: 0 } };
    expect(text(200, ok({ ...st, position: { ...pos, S: null, no_data: true, min_at_risk: 25 } }))).toContain("no data (fewer than 25 tokens at risk)");
    cleanup();
    const t = text(200, ok({ ...st, position: { ...pos, S: null, no_data: true, min_at_risk: null } }));
    expect(t).toContain("curve at hour 8: no data.");
    expect(t).not.toContain("fewer than");
  });
});
