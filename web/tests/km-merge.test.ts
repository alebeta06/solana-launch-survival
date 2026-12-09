import { describe, expect, it } from "vitest";
import { ciKey, LOG_T0, mergeKm, sKey } from "@/lib/km-merge";
import { horizon, hours, kPct, num, pct, ratio, usd } from "@/lib/format";

const p = (t_h: number, S: number | null, n = 100) =>
  ({ t_h, S, ci_low: S === null ? null : S - 0.1, ci_high: S === null ? null : S + 0.1, n_at_risk: n, no_data: S === null });

describe("mergeKm (overlaid step curves on one x grid)", () => {
  const rows = mergeKm([
    { launchpad: "a", points: [p(0, 0.9), p(6, 0.5), p(24, 0.3)] },
    { launchpad: "b", points: [p(0, 0.8), p(1, 0.6), p(6, null)] },
  ]);
  it("uses the union of event times; t = 0 is drawn at LOG_T0", () => {
    expect(rows.map((r) => r.t_h)).toEqual([0, 1, 6, 24]);
    expect(rows[0]!.t).toBe(LOG_T0);
  });
  it("evaluates each step function exactly (last point ≤ t), never interpolating", () => {
    expect(rows.map((r) => r[sKey("a")])).toEqual([0.9, 0.9, 0.5, 0.3]);
    expect(rows[1]![ciKey("a")]).toEqual([0.8, 1]);
  });
  it("does not extend a curve past its last point, and keeps 'no data' points empty", () => {
    expect(rows.map((r) => r[sKey("b")])).toEqual([0.8, 0.6, null, null]);
    expect(rows[2]![ciKey("b")]).toBeNull();
  });
});

describe("en-US formatting", () => {
  it("numbers and percentages", () => {
    expect(num(1234)).toBe("1,234");
    expect(pct(0.6)).toBe("60.0%");
    expect(pct(null)).toBe("no data");
  });
  it("parameter windows stay in hours; horizons switch to days from 48 h", () => {
    expect(hours(24)).toBe("24\u00a0h");
    expect(hours(48)).toBe("48\u00a0h");
    expect([1, 6, 24, 168, 336].map(horizon)).toEqual(["1\u00a0h", "6\u00a0h", "24\u00a0h", "7\u00a0d", "14\u00a0d"]);
  });
  it("figure and unit are joined by a no-break space (U+00A0), never a breakable one", () => {
    const out = [hours(24), hours(1.5, 1), horizon(1), horizon(168), horizon(336), usd(100), pct(0.12, 0), ratio(3, 25)];
    expect(out).toEqual(["24\u00a0h", "1.5\u00a0h", "1\u00a0h", "7\u00a0d", "14\u00a0d", "$100", "12%", "12.0%"]);
    for (const s of out) expect(s).not.toMatch(/[ \t\n]/); // U+0020 / tab / newline: places where a line can break
  });
  it("kPct: count with its share, one decimal (two below 1 %), no-break space, 'no data' when undefined", () => {
    expect(kPct(61, 20581)).toBe("61\u00a0(0.30%)");
    expect(kPct(0, 1475)).toBe("0\u00a0(0.0%)");
    expect(kPct(18108, 20581)).toBe("18,108\u00a0(88.0%)");
    expect(kPct(1475, 1475)).toBe("1,475\u00a0(100.0%)");
    expect(kPct(1, 20581)).toBe("1\u00a0(0.00%)"); // below 0.005 % the share rounds to 0.00%; the count shows it is not zero
    expect([kPct(null, 10), kPct(1, 0), kPct(1, null)]).toEqual(["no data", "no data", "no data"]);
  });
});
