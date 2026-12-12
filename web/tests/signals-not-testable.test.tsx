// @vitest-environment jsdom
// "Why discarded": the not-testable reason is shown compact ("43 with · 7 without"), with ONE note above the table whose
// minimum comes from the file (meta.params.min_group = MIN_GROUP of derive-signals), never written by hand. Other reasons stay whole.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { notTestableCell, SignalsView } from "@/components/views";
import { SCHEMAS } from "@/lib/schemas";

afterEach(cleanup);
const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "signals.json"), "utf8"));
const NT = "not testable: 43 with the signal and 7 without (minimum 30 in each group)";

/** The fixture plus two not-testable P1 rows, with min_group in the params. */
function file(minGroup: number | undefined) {
  const base = raw.signals[1];
  const extra = [
    { ...base, id: "nt@meteora-dbc", label: "Not testable signal", launchpad: "meteora-dbc", n: 50, n_positive: 43, discard_reason: NT },
    { ...base, id: "nt@pump-fun", label: "Not testable signal", launchpad: "pump-fun", n: 50, n_positive: 2, discard_reason: "not testable: 2 with the signal and 48 without (minimum 30 in each group); 3 without data" },
  ];
  const signals = [...raw.signals, ...extra];
  const { by_lote: _byLote, ...rest } = raw; // extra rows have no by-lote row: the table by batch is not what this test is about
  return SCHEMAS.signals.parse({ ...rest, meta: { ...raw.meta, params: { ...raw.meta.params, ...(minGroup === undefined ? {} : { min_group: minGroup }) } },
    signals, multiple_testing: { ...raw.multiple_testing, signals_tested: signals.length, bonferroni_threshold: raw.multiple_testing.alpha / signals.length } });
}

describe("not testable", () => {
  it("notTestableCell: compact form of derive-signals' reason; any other reason → null (kept whole)", () => {
    expect(notTestableCell(NT)).toBe("43 with · 7 without");
    expect(notTestableCell(`${NT}; 3 without data`)).toBe("43 with · 7 without · 3 without data");
    expect(notTestableCell("log-rank p = 0.2 ≥ Bonferroni threshold 0.004")).toBeNull();
    expect(notTestableCell(null)).toBeNull();
  });
  it("the cell is compact, the note appears once above the table, and its minimum is the file's min_group", () => {
    const { container } = render(<SignalsView signals={file(30)} />);
    const notes = container.querySelectorAll("[data-not-testable-note]");
    expect(notes.length).toBe(1); // only the P1 table has not-testable rows
    expect(notes[0]!.textContent).toBe("Not testable: fewer than 30 tokens with or without the signal (minimum 30 per group).");
    expect(notes[0]!.nextElementSibling!.querySelector("table.signals")).not.toBeNull(); // right above its table
    const why = [...container.querySelectorAll('td[data-label="Why discarded"]')].map((td) => td.textContent);
    expect(why).toContain("43 with · 7 without");
    expect(why).toContain("2 with · 48 without · 3 without data");
    expect(why).toContain("synthetic: no variation"); // other reasons: full text
    expect(why.some((w) => w?.startsWith("not testable"))).toBe(false);
  });
  it("the minimum follows the file (25 → 25), and is 'no data' if the file lacks it", () => {
    expect(render(<SignalsView signals={file(25)} />).container.querySelector("[data-not-testable-note]")!.textContent).toContain("fewer than 25 tokens");
    cleanup();
    expect(render(<SignalsView signals={file(undefined)} />).container.querySelector("[data-not-testable-note]")!.textContent).toContain("fewer than no data tokens");
  });
});
