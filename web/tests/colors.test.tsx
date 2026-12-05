// @vitest-environment jsdom
// Each launchpad has ONE color, the same in every view (colors follow the entity, never its rank or the set shown).
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ChainView, ConfusionTables, KmView, MegafilterByAge, OverviewView } from "@/components/views";
import { colorOf, LAUNCHPAD_ORDER, slotOf } from "@/lib/colors";
import { SCHEMAS, type FindingName, type FindingOf } from "@/lib/schemas";

afterEach(cleanup);
const FIX = path.join(import.meta.dirname, "fixtures");
const fx = <K extends FindingName>(k: K): FindingOf<K> =>
  SCHEMAS[k].parse(JSON.parse(fs.readFileSync(path.join(FIX, `${k}.json`), "utf8"))) as FindingOf<K>;

describe("launchpad colors", () => {
  it("every view paints a given launchpad with the same color", () => {
    const km = fx("km"), naive = fx("naive"), signals = fx("signals"), chain = fx("chain");
    const views = [<KmView key="k" km={km} />, <ConfusionTables key="c" naive={naive} />, <MegafilterByAge key="m" naive={naive} />,
      <ChainView key="ch" chain={chain} />, <OverviewView key="o" km={km} naive={naive} signals={signals} />];
    const seen = new Map<string, Set<string>>();
    let views_with_launchpads = 0;
    for (const v of views) {
      const { container } = render(v);
      const els = [...container.querySelectorAll<HTMLElement>("[data-launchpad]")];
      if (els.length) views_with_launchpads++;
      for (const el of els) {
        const lp = el.dataset.launchpad!, color = el.dataset.color!;
        const swatch = el.querySelector<HTMLElement>(".swatch")!;
        expect(swatch.style.background).toBe(color);
        if (!seen.has(lp)) seen.set(lp, new Set());
        seen.get(lp)!.add(color);
      }
      cleanup();
    }
    expect(views_with_launchpads).toBe(views.length);
    for (const [lp, colors] of seen) expect([...colors], lp).toEqual([colorOf(lp)]);
    // different launchpads on screen never share a color
    const all = [...seen.keys()].map(colorOf);
    expect(new Set(all).size).toBe(all.length);
  });

  it("is fixed per entity: known launchpads have distinct slots 1–6, independent of order or subset", () => {
    expect(LAUNCHPAD_ORDER.map(slotOf)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(colorOf("meteora-dbc")).toBe("var(--lp-2)");
    const unknown = slotOf("some-new-launchpad");
    expect(unknown).toBeGreaterThanOrEqual(7);
    expect(slotOf("some-new-launchpad")).toBe(unknown);
  });
});
