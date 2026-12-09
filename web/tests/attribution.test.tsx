// @vitest-environment jsdom
// CoinGecko attribution, per its guide (brand.coingecko.com/resources/attribution-guide, read 2026-12-07): close to the data, minimal.
// Rule: every block of CoinGecko data (.data-block[data-source=coingecko|both]) has exactly one attribution, as its own child;
// no attribution outside a block (the footer has none); the census block (data-source=rpc) has none and carries "Source: Solana RPC
// (Helius)"; a mixed block carries both lines; blocks are not nested. Checked on every route with fixtures and with no findings.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ReactElement } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/", notFound: () => { throw new Error("notFound"); } }));

import SiteLayout from "@/app/(site)/layout";
import Overview from "@/app/(site)/page";
import Launchpads from "@/app/(site)/launchpads/page";
import Signals from "@/app/(site)/signals/page";
import ObviousVsCorrect from "@/app/(site)/obvious-vs-correct/page";
import Check from "@/app/(site)/check/page";
import Methodology from "@/app/(site)/methodology/page";
import Embed from "@/app/embed/[chart]/page";
import { CheckResult } from "@/components/CheckResult";
import { ATTRIBUTION } from "@/lib/server/check";

afterEach(cleanup);
const SITE: Array<[string, () => ReactElement]> = [
  ["/", Overview], ["/launchpads", Launchpads], ["/signals", Signals], ["/obvious-vs-correct", ObviousVsCorrect],
  ["/check", Check], ["/methodology", Methodology],
];
const EMBEDS = ["km", "megafilter-by-age", "reserve-vs-activity"];
const UTM = "utm_source=solana-launch-survival&utm_medium=referral";
const TEXT = "On-chain data provided by GeckoTerminal · Powered by CoinGecko API";
const RPC = "Source: Solana RPC (Helius)";

/** Checks the rule on a rendered tree; returns how many blocks of each source it found. */
function checkRule(root: HTMLElement) {
  const blocks = [...root.querySelectorAll<HTMLElement>(".data-block")];
  for (const b of blocks) expect(b.parentElement?.closest(".data-block"), "nested data blocks").toBeNull();
  const all = [...root.querySelectorAll<HTMLElement>(".attribution")];
  for (const a of all) {
    const block = a.closest<HTMLElement>(".data-block");
    expect(block, "attribution outside a data block").not.toBeNull();
    expect(a.parentElement, "attribution not a direct child of its block").toBe(block);
    expect(a.textContent).toBe(TEXT);
    const hrefs = [...a.querySelectorAll("a")].map((x) => x.getAttribute("href"));
    expect(hrefs).toEqual([`https://www.geckoterminal.com/?${UTM}`, `https://www.coingecko.com/en/api?${UTM}`]);
  }
  const count = { coingecko: 0, rpc: 0, both: 0 };
  for (const b of blocks) {
    const src = b.dataset.source as keyof typeof count;
    expect(Object.keys(count)).toContain(src);
    count[src]++;
    const cg = b.querySelectorAll(".attribution").length, rpc = [...b.querySelectorAll(".source-rpc")];
    // A "both" block right after an "rpc" block shares that block's RPC line (never two RPC lines in a row).
    const shared = src === "both" && b.hasAttribute("data-rpc-line-above");
    if (shared) {
      const prev = b.previousElementSibling as HTMLElement | null;
      expect(prev?.dataset.source, "rpc-line-above: the block just before is an RPC block").toBe("rpc");
      expect(prev!.lastElementChild!.className).toBe("source-rpc");
    }
    expect(cg, `${src} block: CoinGecko attributions`).toBe(src === "rpc" ? 0 : 1);
    expect(rpc.length, `${src} block: RPC source lines`).toBe(src === "coingecko" || shared ? 0 : 1);
    for (const r of rpc) expect(r.textContent).toBe(RPC);
    // The source lines close the block: nothing of the block's data comes after them.
    const tail = [...b.children].slice(-(src === "both" && !shared ? 2 : 1)).map((x) => x.className);
    expect(tail).toEqual(src === "both" ? (shared ? ["attribution"] : ["source-rpc", "attribution"]) : [src === "rpc" ? "source-rpc" : "attribution"]);
  }
  expect(root.querySelectorAll("footer .attribution").length, "attribution in a footer").toBe(0);
  return count;
}

for (const [label, dir] of [["fixtures", path.join(import.meta.dirname, "fixtures")], ["no findings", fs.mkdtempSync(path.join(os.tmpdir(), "findings-none-"))]] as const) {
  describe(`one attribution per CoinGecko data block (${label})`, () => {
    const prev = process.env.FINDINGS_DIR;
    beforeAll(() => { process.env.FINDINGS_DIR = dir; });
    afterAll(() => { if (prev === undefined) delete process.env.FINDINGS_DIR; else process.env.FINDINGS_DIR = prev; });
    for (const [route, Page] of SITE)
      it(route, () => { checkRule(render(<SiteLayout><Page /></SiteLayout>).container); });
    for (const chart of EMBEDS)
      it(`/embed/${chart}`, async () => {
        const c = checkRule(render(await Embed({ params: Promise.resolve({ chart }) })).container);
        if (label === "fixtures") expect(c.coingecko).toBeGreaterThan(0);
        else expect(c.coingecko + c.rpc + c.both).toBe(0); // no data → no block, no attribution
      });
  });
}

describe("blocks present with fixtures (the rule is not vacuous)", () => {
  const prev = process.env.FINDINGS_DIR;
  beforeAll(() => { process.env.FINDINGS_DIR = path.join(import.meta.dirname, "fixtures"); });
  afterAll(() => { if (prev === undefined) delete process.env.FINDINGS_DIR; else process.env.FINDINGS_DIR = prev; });
  const blocks = (Page: () => ReactElement) => checkRule(render(<SiteLayout><Page /></SiteLayout>).container);
  it("/launchpads: KM chart and its horizon tables are ONE block (same data); with the disclosures closed, 1 CoinGecko block", () => {
    const { container } = render(<SiteLayout><Launchpads /></SiteLayout>);
    checkRule(container);
    const visible = [...container.querySelectorAll<HTMLElement>(".data-block")].filter((b) => !b.closest("details:not([open])"));
    expect(visible.map((b) => b.dataset.source)).toEqual(["coingecko"]);
    expect(visible[0]!.querySelector("svg, .recharts-responsive-container, [aria-label^='Kaplan-Meier']")).not.toBeNull();
    expect(visible[0]!.textContent).toContain("Survival S(t)");
  });
  it("/embed/km: chart and horizon tables in one block, one attribution", async () => {
    const { container } = render(await Embed({ params: Promise.resolve({ chart: "km" }) }));
    expect(checkRule(container)).toEqual({ coingecko: 1, rpc: 0, both: 0 });
    expect(container.querySelectorAll(".attribution").length).toBe(1);
  });
  it("/: KM stats, reserve/activity cards, signals", () => expect(blocks(Overview).coingecko).toBe(3));
  it("/obvious-vs-correct: every confusion set and megafilter by age", () => expect(blocks(ObviousVsCorrect).coingecko).toBeGreaterThanOrEqual(2));
  it("/signals: signals block, census (RPC only) and the CoinGecko-vs-chain contrast (both)", () => {
    const { container } = render(<SiteLayout><Signals /></SiteLayout>);
    expect(checkRule(container)).toEqual({ coingecko: 1, rpc: 1, both: 1 });
    const census = container.querySelector<HTMLElement>(".data-block.census")!;
    expect(census.dataset.source).toBe("rpc");
    expect(census.querySelectorAll(".attribution").length).toBe(0);
    expect(census.textContent).not.toMatch(/CoinGecko|GeckoTerminal/);
    // one "Source: Solana RPC (Helius)" for the census + contrast, right under the chain table's block
    expect([...container.querySelectorAll(".source-rpc")].length).toBe(1);
    expect(census.lastElementChild!.className).toBe("source-rpc");
  });
});

describe("/check result", () => {
  const base = { mint: "M", fetched_at: "2026-12-06T12:00:00.000Z", calls: 3, attribution: ATTRIBUTION, cached: false };
  for (const [label, body] of [["no pools", { ...base, kind: "no_pools" }], ["not a launchpad", { ...base, kind: "not_launchpad", dexes: ["orca"] }]] as const)
    it(label, () => expect(checkRule(render(<CheckResult http={200} body={body} />).container)).toEqual({ coingecko: 1, rpc: 0, both: 0 }));
  it("error: no data, no block", () => expect(checkRule(render(<CheckResult http={503} body={{ message: "off" }} />).container)).toEqual({ coingecko: 0, rpc: 0, both: 0 }));
  it("API answer links carry the same UTM", () => expect(ATTRIBUTION.links.every((l) => l.includes(UTM))).toBe(true));
});
