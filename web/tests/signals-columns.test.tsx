// @vitest-environment jsdom
// Signals table: the main reading is S with / S without (KM at the horizon) and the direction of the effect; precision and recall
// are secondary and say they are complete cases, with the number of censored tokens left out. Every figure comes from the file.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { completeCases, effectCell, pValue, sCell, SignalsView } from "@/components/views";
import { SCHEMAS } from "@/lib/schemas";

afterEach(cleanup);
const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "signals.json"), "utf8"));
const parse = (x: unknown) => SCHEMAS.signals.parse(x);
/** Cell texts of one column; the no-break spaces of the formatters (U+00A0) read as plain spaces here. */
const cellsOf = (c: HTMLElement, label: string) => [...c.querySelectorAll(`td[data-label="${label}"]`)].map((td) => td.textContent!.replace(/\u00a0/g, " "));

describe("signals table columns", () => {
  it("S with, S without and Effect come before precision and recall, which are labelled complete cases", () => {
    const { container } = render(<SignalsView signals={parse(raw)} />);
    const heads = [...container.querySelector("table.signals")!.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads.slice(0, 5)).toEqual(["Launchpad", "Status", "S with", "S without", "Effect"]);
    expect(heads.indexOf("Precision / recall (complete cases)")).toBeGreaterThan(heads.indexOf("Effect"));
    expect(heads).not.toContain("Recall (complete cases)");
    // why a pair is discarded comes right after precision / recall; the descriptive 2nd horizon and the period close the table
    expect(heads.slice(-4)).toEqual(["Precision / recall (complete cases)", "Why discarded", "2nd horizon (descriptive)", "Period"]);
    expect(heads).not.toContain("Precision (complete cases)");
  });
  it("cells: S as a percentage; a withheld S says 'fewer than <min> at risk (k)' with min from the file; effect; complete cases with k", () => {
    const { container } = render(<SignalsView signals={parse(raw)} />);
    expect(cellsOf(container, "S with")).toEqual(["60.0%", "no data", "fewer than 30 at risk (29)"]);
    expect(cellsOf(container, "S without")).toEqual(["40.0%", "no data", "2.0%"]);
    expect(cellsOf(container, "Effect")).toEqual(["↑ higher with the signal (log-rank)", "no data", "↓ lower with the signal (log-rank)"]);
    // one column, the k label once: "precision / recall (complete cases, k censored excluded)"
    expect(cellsOf(container, "Precision / recall (complete cases)")).toEqual(["70.0% / 30.0% (complete cases, 12 censored excluded)", "no data / no data", "55.0% / 40.0% (complete cases, 457 censored excluded)"]);
    for (const c of cellsOf(container, "Precision / recall (complete cases)")) expect(c.match(/complete cases/g)?.length ?? 0).toBeLessThanOrEqual(1);
  });
  it("the minimum follows the file (25 → 25); without it, or without the count, the cell is 'no data'", () => {
    expect(sCell(null, 29, 25)).toBe("fewer than 25 at risk (29)");
    expect(sCell(null, 29, null)).toBe("no data");
    expect(sCell(null, undefined, 30)).toBe("no data");
    expect(sCell(0, 0, 30)).toBe("0.0%"); // a published S of 0 is a value, not a withheld one
    expect(effectCell(null)).toBe("no data");
    expect(effectCell({ direction: "none", source: "page_bootstrap_diff_S", o_minus_e: null })).toBe("no difference (page bootstrap ΔS)");
    expect(effectCell({ direction: "lower", source: "logrank_o_minus_e", o_minus_e: 111.5, crosses: { first_h: 39 } }))
      .toBe("↓ lower with the signal (log-rank) · curves cross at +39 h");
    expect(effectCell({ direction: "higher", source: "logrank_o_minus_e", o_minus_e: -1, crosses: null })).toBe("↑ higher with the signal (log-rank)");
    expect(completeCases(undefined)).toBeNull();
  });
  it("rendered: the minimum is the file's (min_at_risk 25), and each group shows its own at-risk count", () => {
    const sig = { ...raw, meta: { ...raw.meta, params: { ...raw.meta.params, min_at_risk: 25 } },
      signals: raw.signals.map((s: { id: string }) => (s.id === "s3" ? { ...s, km: { with: null, without: null }, km_at_risk: { with: 29, without: 7 } } : s)) };
    const { container } = render(<SignalsView signals={parse(sig)} />);
    expect(cellsOf(container, "S with")[2]).toBe("fewer than 25 at risk (29)");
    expect(cellsOf(container, "S without")[2]).toBe("fewer than 25 at risk (7)");
  });
  it("rendered: a crossing in the file reads '· curves cross at +X h' after the direction; hour 0 is refused by the schema", () => {
    const withCross = (first_h: number) => ({ ...raw, signals: raw.signals.map((s: { id: string; effect: object }) => (s.id === "s3"
      ? { ...s, effect: { ...s.effect, crosses: { first_h } } } : s)) });
    const { container } = render(<SignalsView signals={parse(withCross(39))} />);
    expect(cellsOf(container, "Effect")).toEqual(["↑ higher with the signal (log-rank)", "no data", "↓ lower with the signal (log-rank) · curves cross at +39 h"]);
    expect(() => parse(withCross(0))).toThrow();
  });
  it("log-rank p: the main table uses the by-batch formatter ('< 0.0001' below 1e-4, 4 decimals otherwise)", () => {
    expect(pValue(0.00009)).toBe("< 0.0001");
    expect(pValue(0.0001)).toBe("0.0001");
    expect(pValue(null)).toBe("no data");
    const sig = { ...raw, by_lote: undefined, signals: raw.signals.map((s: { id: string; logrank: object }) => (s.id === "s3" ? { ...s, logrank: { ...s.logrank, p: 1e-9 } } : s)) };
    const { container } = render(<SignalsView signals={parse(sig)} />);
    expect(cellsOf(container, "Log-rank p")[2]).toMatch(/^< 0\.0001/);
  });
  it("375 px: every '(complete cases, …)' note sits in a cell that wraps, and the stacked (≤ 720 px) style lets it break lines", () => {
    const { container } = render(<SignalsView signals={parse(raw)} />);
    const notes = [...container.querySelectorAll("td .ci")].filter((e) => /complete cases/.test(e.textContent!));
    expect(notes.length).toBeGreaterThan(0);
    for (const n of notes) expect(n.closest("td")!.classList.contains("wrap")).toBe(true);
    const css = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "globals.css"), "utf8");
    const mobile = css.slice(css.indexOf("@media (max-width: 720px)"));
    expect(mobile).toMatch(/table\.stackable td\.wrap \.ci \{[^}]*white-space: normal/);
    expect(mobile).toMatch(/table\.stackable td\.wrap > span \{[^}]*min-width: 0/);
  });
  it("2nd horizon: S with / without (with the same rule) and the precision with its complete-case k", () => {
    const sig = { ...raw, signals: raw.signals.map((s: { id: string }) => (s.id === "s3"
      ? { ...s, secondary_horizon: { horizon_h: 336, n: 500, precision: 0.1, recall: 1, excluded_censored: 478, km: { with: null, without: null }, km_at_risk: { with: 2, without: 0 } } }
      : s)) };
    const { container } = render(<SignalsView signals={parse(sig)} />);
    expect(cellsOf(container, "2nd horizon (descriptive)")).toContain(
      "At 14 d: S with fewer than 30 at risk (2) · S without fewer than 30 at risk (0) · precision 10.0% (complete cases, 478 censored excluded)");
  });
});

describe("signals: where the period starts", () => {
  it("explains a period that starts before the first cohort, every figure from the file; nothing without them", async () => {
    const { periodNote, SignalsView } = await import("@/components/views");
    const { SCHEMAS } = await import("@/lib/schemas");
    const fs = await import("node:fs"), path = await import("node:path");
    const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "signals.json"), "utf8"));
    const s = SCHEMAS.signals.parse({ ...raw, meta: { ...raw.meta, params: { ...raw.meta.params, max_age_at_capture_h: 168,
      lotes: [{ lote: "2", cohorts: ["2026-12-04", "2026-12-11"] }, { lote: "1", cohorts: ["2026-12-02"] }] } },
      signals: raw.signals.map((x: any, i: number) => ({ ...x, period: { ...x.period, from: i === 1 ? "2026-11-25T19:52:29Z" : "2026-11-26T00:00:00Z" } })) });
    const t = (periodNote(s) ?? "").replace(/ /g, " ");
    expect(t).toBe("Periods start on 2026-11-25, before the first cohort (2026-12-02): each capture also takes the pools megafilter still lists that are younger than 7 d, so the first one reaches back about that far.");
    expect(periodNote(SCHEMAS.signals.parse(raw))).toBeNull();
    const { container } = render(<SignalsView signals={s} />);
    expect(container.querySelector("[data-period-note]")).not.toBeNull();
  });
});

describe("signals P2: descriptive horizon 24 h after the landmark", () => {
  const EARLY = "+24 h after landmark (descriptive)";
  const withEarly = (km: { with: number | null; without: number | null }, atRisk = { with: 29, without: 812 }) => ({ ...raw,
    signals: raw.signals.map((s: { id: string; n: number }) => (s.id === "s3" ? { ...s, early_horizon: { since_landmark_h: 24, horizon_h: 25, n: s.n, km, km_at_risk: atRisk } } : s)) });
  const heads = (t: Element) => [...t.querySelectorAll("thead th")].map((th) => th.textContent);
  it("its own column, only in the table that has it (P2), right before the 14 d one; P1 keeps its columns", () => {
    const { container } = render(<SignalsView signals={parse(withEarly({ with: 0.5, without: 0.25 }))} />);
    const [p1, p2] = [...container.querySelectorAll("table.signals")];
    expect(heads(p1!)).not.toContain(EARLY);
    expect(heads(p2!).slice(-3)).toEqual([EARLY, "2nd horizon (descriptive)", "Period"]);
    expect(cellsOf(container, EARLY)).toEqual(["S with 50.0% · S without 25.0%"]);
  });
  it("same rule of the minimum at risk as the main S (from the file); absent → no column at all", () => {
    const { container } = render(<SignalsView signals={parse(withEarly({ with: null, without: 0.25 }))} />);
    expect(cellsOf(container, EARLY)).toEqual(["S with fewer than 30 at risk (29) · S without 25.0%"]);
    cleanup();
    const { container: c2 } = render(<SignalsView signals={parse(raw)} />);
    expect(cellsOf(c2, EARLY)).toEqual([]);
    for (const t of c2.querySelectorAll("table.signals")) expect(heads(t)).not.toContain(EARLY);
  });
});
