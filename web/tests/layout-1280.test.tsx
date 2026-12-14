// Real layout at 1280 px (headless Chromium): the Launchpads horizon tables fit their column, 7 d and 14 d included, without
// horizontal scroll (a withheld cell is short: "< 30 at risk (k of n)", its counts on a second line).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { chromeBin, openPage } from "./browser";
import { KmView, SignalsView } from "@/components/views";
import { SCHEMAS } from "@/lib/schemas";

const BIN = chromeBin();
const css = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "globals.css"), "utf8");
const page = (body: string) => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${body}</body></html>`;
const KM = process.env.LAYOUT_KM_FILE ?? path.join(import.meta.dirname, "fixtures", "km.json");

/**
 * The worst case of the real data (13-dic dry-run): the longest launchpad name, 5-digit counts, and 7 d and 14 d withheld with
 * 5-digit died / left counts. Built from the fixture (synthetic values), so the test does not depend on data/findings.
 */
function wide(raw: any) {
  const v = raw.variants.find((x: any) => x.main);
  const lp = (name: string) => ({ ...v.launchpads[0], launchpad: name, n_tokens: 27820, n_in_km: 25488, n_out_of_km: 2330, n_dead_T0: 1546,
    horizons: v.launchpads[0].horizons.map((h: any) => (h.horizon_h >= 168
      ? { ...h, S: null, ci_low: null, ci_high: null, no_data: true, n_at_risk: 23, events: 20365, censored: 2177 } : h)) });
  return { ...raw, variants: [{ ...v, launchpads: ["raydium-launchlab", "meteora-dbc", "letsbonk-fun"].map(lp) }] };
}

/** Horizon tables of the main variant: wrapper scroll vs client width, and the right edge of the 7 d / 14 d headers. */
export async function measureKm(width: number, kmFile = KM, transform: (raw: any) => unknown = (x) => x) {
  const km = SCHEMAS.km.parse(transform(JSON.parse(fs.readFileSync(kmFile, "utf8"))));
  const p = await openPage(BIN!, page(`<main>${renderToStaticMarkup(<KmView km={km} />)}</main>`), width);
  try {
    return await p.evaluate<{ vw: number; doc: number; tables: { scroll: number; client: number; wrapRight: number; d7: number; d14: number }[] }>(`(() => {
      const tables = [...document.querySelectorAll("table.stackable")].slice(0, 2).map((t) => {
        const w = t.parentElement, wr = w.getBoundingClientRect().right;
        const th = (label) => { const h = [...t.querySelectorAll("thead th")].find((x) => x.textContent === label); return h ? h.getBoundingClientRect().right : -1; };
        return { scroll: w.scrollWidth, client: w.clientWidth, wrapRight: wr, d7: th("7\\u00a0d"), d14: th("14\\u00a0d") };
      });
      return { vw: innerWidth, doc: document.documentElement.scrollWidth, tables };
    })()`);
  } finally { p.close(); }
}

describe.skipIf(!BIN)(`layout at 1280 px (chromium: ${BIN ?? "not found, skipped"})`, () => {
  it("Launchpads: S(t) and at-risk tables fit without horizontal scroll; 7 d and 14 d inside the column", async () => {
    const r = await measureKm(1280);
    if (process.env.LAYOUT_KM_FILE) console.log(JSON.stringify(r));
    expect(r.tables.length).toBe(2);
    for (const t of r.tables) {
      expect(t.scroll).toBeLessThanOrEqual(t.client);
      expect(t.d7).toBeGreaterThan(0);
      expect(t.d14).toBeLessThanOrEqual(t.wrapRight + 0.5);
    }
    expect(r.doc).toBeLessThanOrEqual(r.vw);
  }, 30_000);
  it("the widest real case (long names, 5-digit counts, 7 d and 14 d withheld) fits too", async () => {
    const r = await measureKm(1280, path.join(import.meta.dirname, "fixtures", "km.json"), wide);
    for (const t of r.tables) { expect(t.scroll).toBeLessThanOrEqual(t.client); expect(t.d14).toBeLessThanOrEqual(t.wrapRight + 0.5); }
  }, 30_000);
  it("Signals P2: the descriptive 24 h column keeps the row height (in the 14 d cell it made each row ~70% taller, 13-dic)", async () => {
    const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "signals.json"), "utf8"));
    const early = { ...raw, signals: raw.signals.map((s: any) => (s.question === "P2" ? { ...s, early_horizon: { since_landmark_h: 24, horizon_h: 25, n: s.n,
      km: { with: null, without: 0.123 }, km_at_risk: { with: 29, without: 12345 } } } : s)) };
    const rowH = async (x: unknown) => {
      const p = await openPage(BIN!, page(`<main>${renderToStaticMarkup(<SignalsView signals={SCHEMAS.signals.parse(x)} />)}</main>`), 1280);
      try {
        return await p.evaluate<number[]>(`[...document.querySelectorAll("table.signals")].at(-1).querySelectorAll("tbody tr:not(.group)")
          .values().map((r) => Math.round(r.getBoundingClientRect().height)).toArray()`);
      } finally { p.close(); }
    };
    const [without, withCol] = [await rowH(raw), await rowH(early)];
    expect(withCol.length).toBeGreaterThan(0);
    expect(withCol).toEqual(without);
  }, 30_000);
});
