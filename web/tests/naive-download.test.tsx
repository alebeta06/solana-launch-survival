// @vitest-environment jsdom
// naive.json: each confusion set is one lote, shown with its download range; megafilter by age shows its own read time (t0).
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ConfusionTables, MegafilterByAge, OverviewView } from "@/components/views";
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
  it("every confusion set shows its download range, in the tables and on the overview", () => {
    const n = withDownload();
    const t = render(<ConfusionTables naive={n} />);
    expect(t.container.querySelectorAll("[data-download]").length).toBe(n.confusion_sets.length);
    expect(t.container.textContent).toContain(TEXT);
    cleanup();
    const o = render(<OverviewView km={null} naive={n} signals={null} />);
    expect(o.container.textContent).toContain(TEXT);
  });
  it("megafilter by age shows the t0 read from meta.params", () => {
    const { container } = render(<MegafilterByAge naive={withDownload()} />);
    expect(container.querySelector("[data-megafilter-t0]")?.textContent).toContain("2026-12-05 19:01 UTC");
  });
});
