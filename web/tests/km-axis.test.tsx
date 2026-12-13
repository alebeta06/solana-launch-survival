// @vitest-environment jsdom
// KM x axis on a narrow chart: horizon ticks alternate between two rows, so 7 d and 14 d never overlap on a phone.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { StaggerTick, STAGGER_BELOW_PX } from "@/components/charts";

afterEach(cleanup);
const tick = (index: number, value: number) =>
  render(<svg><StaggerTick x={100} y={50} index={index} payload={{ value }} /></svg>).container.querySelector("text")!;

describe("StaggerTick", () => {
  it("even ticks on the first row, odd ticks one row lower; label = horizon()", () => {
    const a = tick(2, 24), b = tick(3, 168), c = tick(4, 336);
    expect([a.getAttribute("y"), b.getAttribute("y"), c.getAttribute("y")]).toEqual(["50", "68", "50"]);
    expect([a.textContent, b.textContent, c.textContent]).toEqual(["24 h", "7 d", "14 d"]);
    expect(b.getAttribute("text-anchor")).toBe("middle");
  });
  it("only charts narrower than a phone-ish width stagger", () => {
    expect(STAGGER_BELOW_PX).toBeGreaterThan(375);
    expect(STAGGER_BELOW_PX).toBeLessThan(1158);
  });
});

describe("megafilter chart: log y axis", () => {
  it("ticks at powers of 10 only, up to the first one ≥ the largest count (which closes the domain)", async () => {
    const { logCountAxis } = await import("@/components/charts");
    expect(logCountAxis([3, 45, 9876])).toEqual({ domain: [1, 10000], ticks: [1, 10, 100, 1000, 10000] });
    expect(logCountAxis([1000])).toEqual({ domain: [1, 1000], ticks: [1, 10, 100, 1000] });
    expect(logCountAxis([0, 7])).toEqual({ domain: [1, 10], ticks: [1, 10] });
    expect(logCountAxis([])).toEqual({ domain: [1, 1], ticks: [1] });
    for (const t of logCountAxis([123456]).ticks) expect(Math.log10(t) % 1).toBe(0);
  });
});
