// @vitest-environment jsdom
// naive.json: each confusion set is one lote, shown with its download range; megafilter by age shows its own read time (t0).
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ConfusionTables, dustNotes, MegafilterByAge, OverviewView, setHeading } from "@/components/views";
import { SCHEMAS, type NaiveFile } from "@/lib/schemas";

afterEach(cleanup);
const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "naive.json"), "utf8"));
const withDownload = (): NaiveFile => SCHEMAS.naive.parse({
  ...raw,
  meta: { ...raw.meta, params: { ...raw.meta.params, megafilter_by_age_t0: "2026-12-05T19:01:31.521Z" } },
  confusion_sets: raw.confusion_sets.map((s: object) => ({ ...s, download: { from: "2026-12-06T18:29:08.351Z", to: "2026-12-06T18:35:03.057Z" } })),
});
const TEXT = "Downloaded 2026-12-06 18:29–2026-12-06 18:35 UTC";

describe("naive: download range and megafilter t0", () => {
  it("the existing fixture (no download field) still validates", () => {
    expect(SCHEMAS.naive.safeParse(raw).success).toBe(true);
  });
  it("a download that is not an ISO UTC timestamp is rejected", () => {
    const bad = { ...raw, confusion_sets: raw.confusion_sets.map((s: object) => ({ ...s, download: { from: "6-dic", to: "2026-12-06T18:35:03.057Z" } })) };
    expect(SCHEMAS.naive.safeParse(bad).success).toBe(false);
  });
  it("the naive \"alive\" (by reserve) is always in typographic quotes; the rule's alive never is", () => {
    const text = render(<ConfusionTables naive={withDownload()} />).container.textContent ?? "";
    for (const x of ["“Alive” by reserve", "Reserve “alive”, rule dead", "Reserve “alive”, inactive now", "Looks “alive” (reserve"]) expect(text).toContain(x);
    expect(text).toContain("Alive by rule");
    expect(text).not.toMatch(/(^|[^“])Alive by reserve|Reserve alive|Looks alive|"alive"|"Alive"/);
  });
  it("the rule's alive is 'still at risk at download − 48 h', said in the column and in a note; not followed 48 h stay outside", () => {
    const n = withDownload();
    const { container } = render(<ConfusionTables naive={{ ...n, confusion_sets: n.confusion_sets.map((s) => ({ ...s, not_followed_48h: [{ launchpad: "pump-fun", n: 1234 }] })) }} />);
    const nb = (s: string | null) => (s ?? "").replace(/\u00a0/g, " ");
    const heads = [...container.querySelectorAll("table.matrix thead th")].map((th) => nb(th.textContent));
    expect(heads).toContain("Alive by rule at download − 48 h"); // 48 from quiet_h
    const notes = [...container.querySelectorAll("[data-rule-note]")].map((p) => nb(p.textContent));
    expect(notes.length).toBe(n.confusion_sets.length);
    expect(notes[0]).toContain("Alive by rule: still at risk at download − 48 h");
    expect(nb(container.textContent)).toContain("Not followed 48 h (outside the matrix): pump-fun 1,234");
  });
  it("matrix: every value cell carries its column name (data-label), so the mobile card layout labels it", () => {
    const { container } = render(<ConfusionTables naive={withDownload()} />);
    const table = container.querySelector("table.matrix")!;
    const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent);
    const rows = [...table.querySelectorAll("tbody tr")];
    expect(rows.length).toBeGreaterThan(0);
    for (const tr of rows) {
      const tds = [...tr.querySelectorAll("td")];
      expect(tds.length).toBe(heads.length);
      expect(tds[0]!.hasAttribute("data-label")).toBe(false); // the launchpad is the card title
      tds.slice(1).forEach((td, i) => expect(td.getAttribute("data-label")).toBe(heads[i + 1]));
    }
  });
  it("every confusion set shows its download range in the tables", () => {
    const n = withDownload();
    const t = render(<ConfusionTables naive={n} />);
    expect(t.container.querySelectorAll("[data-download]").length).toBe(n.confusion_sets.length);
    expect(t.container.textContent).toContain(TEXT);
  });
  it("overview: lote 1, curve reserve, found by its fields whatever the order of the array; with its label, its download and 'All batches →'", () => {
    const base = raw.confusion_sets[0];
    const set = (lote: string, reserve: string, from: string) => ({ ...base, lote, reserve, label: `Batch ${lote} · ${reserve}`, download: { from, to: from } });
    const sets = [set("2", "curve", "2026-12-12T01:00:00.000Z"), set("1", "curve+destination", "2026-12-11T02:00:00.000Z"), set("1", "curve", "2026-12-11T03:00:00.000Z")];
    for (const order of [sets, [...sets].reverse()]) {
      const n = SCHEMAS.naive.parse({ ...raw, confusion_sets: order });
      const { container } = render(<OverviewView km={null} naive={n} signals={null} />);
      const text = container.textContent ?? "";
      expect(text).toContain("Batch 1 · curve");
      expect(text).not.toContain("Batch 1 · curve+destination");
      expect(text).not.toContain("Batch 2");
      expect(text).toContain("Downloaded 2026-12-11 03:00–2026-12-11 03:00 UTC");
      const link = container.querySelector("a[data-all-lotes]");
      expect(link?.textContent).toBe("All batches →");
      expect(link?.getAttribute("href")).toBe("/obvious-vs-correct");
      cleanup();
    }
  });
  it("overview: no lote 1 curve set → no data (never another lote in its place)", () => {
    const n = SCHEMAS.naive.parse({ ...raw, confusion_sets: [{ ...raw.confusion_sets[0], lote: "2", reserve: "curve", label: "Batch 2 · curve" }] });
    const { container } = render(<OverviewView km={null} naive={n} signals={null} />);
    expect(container.textContent).not.toContain("Batch 2");
  });
  it("megafilter by age shows the t0 read from meta.params", () => {
    const { container } = render(<MegafilterByAge naive={withDownload()} />);
    expect(container.querySelector("[data-megafilter-t0]")?.textContent).toContain("2026-12-05 19:01 UTC");
  });
});

describe("naive: set heading", () => {
  it("names the batch's cohorts from meta.params.lotes; without them, no bare 'cohort'", () => {
    const n = withDownload();
    const s0 = { ...n.confusion_sets[0]!, lote: "2", label: "Batch 2 · curve reserve" };
    const withLotes = { ...n.meta.params, lotes: [{ lote: "1", cohorts: ["2026-12-02"] }, { lote: "2", cohorts: ["2026-12-04", "2026-12-07", "2026-12-11"] }] };
    expect(setHeading(s0, withLotes)).toBe("Batch 2 · curve reserve · cohorts 2026-12-04, 2026-12-07, 2026-12-11");
    expect(setHeading({ ...s0, lote: "1", label: "Batch 1 · curve reserve" }, withLotes)).toBe("Batch 1 · curve reserve · cohort 2026-12-02");
    expect(setHeading(s0, n.meta.params)).toBe("Batch 2 · curve reserve");
    expect(setHeading({ ...s0, population: "megafilter_tail" }, withLotes)).toBe("Batch 2 · curve reserve · megafilter tail, not the cohort");
    const { container } = render(<ConfusionTables naive={{ ...n, meta: { ...n.meta, params: withLotes }, confusion_sets: [s0] }} />);
    expect(container.querySelector("h3")!.textContent).toBe("Batch 2 · curve reserve · cohorts 2026-12-04, 2026-12-07, 2026-12-11");
  });
});

describe("naive: destination dust note, per launchpad", () => {
  const cells = (alive: number, n: number) => ({ reserve_alive_activity_alive: 0, reserve_alive_activity_dead: alive, reserve_dead_activity_alive: 0, reserve_dead_activity_dead: n - alive });
  const row = (th: number, alive: number, n = 1000, launchpad = "meteora-dbc") => ({ launchpad, reserve_threshold_usd: th, n, rule: cells(alive, n), active_now: cells(alive, n), revivals: { k: 0, n } });
  const set = (reserve: "curve" | "curve+destination", rows: unknown[]) => ({ population: "cohort", label: `Batch 2 · ${reserve}`, lote: "2", reserve, rows, not_followed_48h: [] });
  const nb = (s: string | null) => (s ?? "").replace(/\u00a0/g, " ");
  it("on the curve + destination set: > $0 with the destination vs the curve alone, and the ≥ $100 row, all from the file", () => {
    const n = SCHEMAS.naive.parse({ ...raw, confusion_sets: [set("curve", [row(0, 180), row(100, 150)]), set("curve+destination", [row(100, 210), row(0, 999), row(1000, 90)])] });
    const { container } = render(<ConfusionTables naive={n} />);
    const notes = [...container.querySelectorAll("[data-dust-note]")].map((p) => nb(p.textContent));
    expect(notes).toEqual(["meteora-dbc: with the destination counted, 999 of 1,000 look “alive” at > $0, against 180 of 1,000 with the curve alone. 789 of them hold some reserve but less than $100 (dust): read the ≥ $100 row, 210 of 1,000."]);
  });
  it("one note per launchpad where > $0 exceeds ≥ $100 by more than half of n; none at exactly half, none for the others", () => {
    const rows = [row(0, 739, 739, "bags-fm"), row(100, 351, 739, "bags-fm"), // 388 > 369.5 → note
      row(0, 1000, 1000, "stonkfun"), row(100, 500, 1000, "stonkfun"), // 500 = n/2 → no note
      row(0, 1000, 1000, "pump-fun"), row(100, 499, 1000, "pump-fun"), // 501 > 500 → note
      row(0, 3242, 3242, "raydium-launchlab"), row(100, 3237, 3242, "raydium-launchlab")];
    const notes = dustNotes(set("curve+destination", rows) as any, []);
    expect(notes.map((t) => t.split(":")[0])).toEqual(["bags-fm", "pump-fun"]);
    // without the curve set of the same batch, the note keeps its own figures and drops the comparison
    expect(nb(notes[0]!)).toBe("bags-fm: with the destination counted, 739 of 739 look “alive” at > $0. 388 of them hold some reserve but less than $100 (dust): read the ≥ $100 row, 351 of 739.");
  });
  it("no note on the curve set, or for a launchpad with a single threshold", () => {
    expect(dustNotes(set("curve", [row(0, 999), row(100, 150)]) as any, [] as any)).toEqual([]);
    expect(dustNotes(set("curve+destination", [row(0, 999)]) as any, [] as any)).toEqual([]);
  });
});
