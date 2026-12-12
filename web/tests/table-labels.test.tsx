// @vitest-environment jsdom
// Every stackable table: under 720 px each row is a card and every value cell shows its column name from data-label.
// So every cell but the first (the card title) must carry data-label = the text of its column header.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ChainView, KmView, MethodologyView, SignalsView } from "@/components/views";
import { SCHEMAS } from "@/lib/schemas";

afterEach(cleanup);
const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", `${f}.json`), "utf8"));

/** Asserts the data-label rule on every table.stackable in root; returns how many tables it checked. */
export function checkLabels(root: HTMLElement): number {
  const tables = [...root.querySelectorAll("table.stackable")];
  for (const t of tables) {
    const heads = [...t.querySelectorAll("thead th")].map((th) => th.textContent);
    const rows = [...t.querySelectorAll("tbody tr:not(.group)")]; // group header rows (one th, full colspan) are not cards
    expect(rows.length).toBeGreaterThan(0);
    for (const tr of rows) {
      const tds = [...tr.querySelectorAll(":scope > td")];
      expect(tds.length).toBe(heads.length);
      expect(tds[0]!.hasAttribute("data-label")).toBe(false);
      tds.slice(1).forEach((td, i) => expect(td.getAttribute("data-label"), `${heads[0]} table, column ${i + 1}`).toBe(heads[i + 1]));
    }
  }
  return tables.length;
}

describe("data-label on stackable tables", () => {
  it("KM: the S(t) table and the at-risk table of every variant", () => {
    const km = SCHEMAS.km.parse(fx("km"));
    const { container } = render(<KmView km={km} />);
    expect(checkLabels(container)).toBe(2 * km.variants.length);
  });
  it("signals: P1 and P2 tables grouped by signal — one full-width group header per signal, then one labelled row per launchpad", () => {
    const signals = SCHEMAS.signals.parse(fx("signals"));
    const { container } = render(<SignalsView signals={signals} />);
    const tables = [...container.querySelectorAll("table.signals")];
    expect(tables.length).toBeGreaterThan(0);
    expect(checkLabels(container)).toBe(tables.length);
    let rowsSeen = 0;
    for (const t of tables) {
      const cols = t.querySelectorAll("thead th").length;
      expect(cols).toBe(15);
      expect([...t.querySelectorAll("thead th")].map((th) => th.textContent)).not.toContain("Signal");
      for (const tb of t.querySelectorAll("tbody")) {
        const groups = tb.querySelectorAll("tr.group");
        expect(groups.length).toBe(1);
        expect(groups[0]!.querySelector("th")!.getAttribute("colspan")).toBe(String(cols));
        rowsSeen += tb.querySelectorAll("tr:not(.group)").length;
      }
      const ids = [...t.querySelectorAll("tr.group th")].map((th) => th.textContent);
      expect(new Set(ids).size).toBe(ids.length); // one header per signal
    }
    expect(rowsSeen).toBe(signals.signals.length);
    const keys = new Set(signals.signals.map((s) => s.id.split("@")[0]));
    expect(container.querySelectorAll("tr.group").length).toBe(keys.size);
  });
  it("chain: the on-chain census table", () => {
    const { container } = render(<ChainView chain={SCHEMAS.chain.parse(fx("chain"))} />);
    expect(checkLabels(container)).toBe(1);
    // every count column has the same format, k (share of n_mints); "Mints" is n itself
    const counts = [...container.querySelectorAll("table.stackable td[data-label]")].filter((td) => td.getAttribute("data-label") !== "Mints");
    expect(counts.length).toBeGreaterThan(0);
    for (const td of counts) expect(td.textContent, td.getAttribute("data-label")!).toMatch(/^\d[\d,]*\u00a0\(\d+\.\d{1,2}%\)$/);
    for (const td of container.querySelectorAll('td[data-label="Mints"]')) expect(td.textContent).toMatch(/^\d[\d,]*$/);
  });
  it("methodology: the table of signals dropped before testing", () => {
    const { container } = render(<MethodologyView km={SCHEMAS.km.parse(fx("km"))} naive={SCHEMAS.naive.parse(fx("naive"))} signals={SCHEMAS.signals.parse({ ...fx("signals"),
      excluded_before_testing: [{ id: "a", label: "Candidate A", reason: "why A", datum: "1 of 2" }, { id: "b", label: "Candidate B", reason: "why B", datum: "" }] })} />);
    expect(container.querySelectorAll("table.excluded").length).toBe(1);
    expect(container.querySelectorAll("table.by-lote").length).toBe(1); // signals by batch (descriptive)
    expect(checkLabels(container)).toBe(2);
  });
});
