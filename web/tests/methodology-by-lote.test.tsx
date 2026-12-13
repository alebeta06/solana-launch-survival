// @vitest-environment jsdom
// Methodology: the descriptive table of the signals by batch, and the limitations paragraph whose examples are read from it
// (never typed). Without by_lote: no table, no claim, no example ids.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { byLoteSummary, MethodologyView, UNSTABLE_EXAMPLES } from "@/components/views";
import { SCHEMAS } from "@/lib/schemas";

afterEach(cleanup);
const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "signals.json"), "utf8"));
/** The fixture with s1 and s3 renamed to the two cited pairs (synthetic values). */
function cited() {
  const ren: Record<string, string> = { s1: UNSTABLE_EXAMPLES[0], s3: UNSTABLE_EXAMPLES[1] };
  const id = (x: string) => ren[x] ?? x;
  return SCHEMAS.signals.parse({ ...raw, signals: raw.signals.map((s: { id: string }) => ({ ...s, id: id(s.id) })),
    by_lote: { ...raw.by_lote, rows: raw.by_lote.rows.map((r: { id: string }) => ({ ...r, id: id(r.id) })) } });
}

describe("signals by batch", () => {
  it("one row per pair, one column per batch and 'all batches' last; status, p, arrow and n from the file", () => {
    const { container } = render(<MethodologyView km={null} naive={null} signals={cited()} />);
    const t = container.querySelector("table.by-lote")!;
    expect([...t.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Pair", "batch 1", "batch 2", "all batches"]);
    const first = [...t.querySelectorAll("tbody tr")[0]!.querySelectorAll("td")].map((td) => td.textContent);
    expect(first).toEqual([UNSTABLE_EXAMPLES[0], "kept, p 0.0010 ↓ n = 200", "discarded, p 0.3000 ↑ n = 300", "kept, p 0.0400 ↑ n = 500"]);
  });
  it("the limitations paragraph cites the two pairs with what by_lote says about each", () => {
    const sig = cited();
    const { container } = render(<MethodologyView km={null} naive={null} signals={sig} />);
    const li = container.querySelector("[data-unstable]")!.textContent!;
    expect(li).toContain("Signal effects are not stable across weekly cohorts.");
    expect(container.textContent!.replace(/\s+/g, " ")).toContain("First-hour volume above the median uses each batch's own median");
    expect(li).toContain(`${UNSTABLE_EXAMPLES[0]}: batch 1 kept (lower), batch 2 discarded (higher), all batches kept (higher)`);
    expect(li).toContain(`${UNSTABLE_EXAMPLES[1]}: ${byLoteSummary(sig.by_lote, UNSTABLE_EXAMPLES[1])}`);
    expect(byLoteSummary(sig.by_lote, "absent@x")).toBe("no data");
  });
  it("p below 0.0001 reads '< 0.0001'; without by_lote there is no table and no claim", () => {
    const sig = cited();
    sig.by_lote!.rows[0]!.per[0]!.p = 1e-54;
    expect(render(<MethodologyView km={null} naive={null} signals={sig} />).container.querySelector("table.by-lote tbody td:nth-child(2)")!.textContent).toMatch(/^kept, p < 0\.0001/);
    cleanup();
    const { by_lote: _b, ...none } = raw;
    const { container } = render(<MethodologyView km={null} naive={null} signals={SCHEMAS.signals.parse(none)} />);
    expect(container.querySelector("table.by-lote")).toBeNull();
    expect(container.querySelector("[data-unstable]")!.textContent).toBe("Stability of signal effects across weekly cohorts: no data.");
  });
});

describe("methodology: censoring (13-dic)", () => {
  const km = SCHEMAS.km.parse(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "km.json"), "utf8")));
  const sp = (s: string | null | undefined) => (s ?? "").replace(/ /g, " ").replace(/\s+/g, " ");
  it("says every token not dead is censored at its download − 48 h, and names the old rule as sensitivity", () => {
    const { container } = render(<MethodologyView km={km} naive={null} signals={null} />);
    const c = sp(container.querySelector("[data-censoring]")!.textContent);
    expect(c).toContain("censored at its own download − 48 h");
    expect(c).toContain("never on its activity");
    expect(c).toContain("\"not followed 48 h\""); // 48 from quiet_h in the file
    expect(c).toContain("The previous rule (censoring at the last sustained hour) is kept as a sensitivity variant");
    const lim = sp(container.querySelector("[data-censoring-limit]")!.textContent);
    expect(lim).toMatch(/^Censoring depends only on the age at download, so it is not informative\./);
    expect(sp(container.textContent)).not.toContain("possible informative censoring");
  });
});
