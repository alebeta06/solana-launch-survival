// @vitest-environment jsdom
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ChainView, ConfusionTables, KmView, MegafilterByAge, MethodologyView, OverviewView, SignalsView } from "@/components/views";
import { datasetState, loadFinding } from "@/lib/findings";
import { NO_DATA } from "@/lib/strings";

afterEach(cleanup);

describe("UI with no findings shows 'no data'", () => {
  const cases: Array<[string, () => React.ReactElement]> = [
    ["KmView", () => <KmView km={null} />],
    ["SignalsView", () => <SignalsView signals={null} />],
    ["ConfusionTables", () => <ConfusionTables naive={null} />],
    ["MegafilterByAge", () => <MegafilterByAge naive={null} />],
    ["ChainView", () => <ChainView chain={null} />],
    ["OverviewView", () => <OverviewView km={null} naive={null} signals={null} />],
    ["MethodologyView", () => <MethodologyView km={null} naive={null} />],
  ];
  for (const [name, el] of cases)
    it(name, () => {
      const { container } = render(el());
      expect(container.textContent).toContain(NO_DATA);
      // No figure may appear when there is no data (digits only come from findings).
      // The only allowed digits are the listing's own question ("30-day survival"), which is not a result.
      expect((container.textContent ?? "").replace('"30-day survival"', "")).not.toMatch(/\d/);
    });
});

describe("loader with an empty findings directory", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "findings-empty-"));
  it("every file is 'missing'", () => {
    for (const n of ["km", "signals", "naive", "chain"] as const) expect(loadFinding(n, dir).status).toBe("missing");
  });
  it("no banner state", () => expect(datasetState(dir)).toEqual({ synthetic: false, frozenAt: null, loaded: 0 }));
  it("an invalid file is 'invalid', not patched", () => {
    fs.writeFileSync(path.join(dir, "km.json"), JSON.stringify({ kind: "km" }));
    expect(loadFinding("km", dir).status).toBe("invalid");
  });
});

describe("methodology lists the signals dropped before testing, from signals.json", () => {
  it("label, reason and datum come from the file", () => {
    const sig = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures/signals.json"), "utf8"));
    sig.excluded_before_testing = [{ id: "x", label: "Synthetic candidate", reason: "synthetic reason", datum: "synthetic datum 7 of 9" }];
    const { container } = render(<MethodologyView km={null} naive={null} signals={sig} />);
    for (const t of ["Synthetic candidate", "synthetic reason", "synthetic datum 7 of 9"]) expect(container.textContent).toContain(t);
  });
});

describe("chain view states its population (the census) and its n apart from the KM n", () => {
  it("census date and n from chain.json; KM n from km.json", () => {
    const ch = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures/chain.json"), "utf8"));
    ch.meta.n = 4321;
    ch.meta.params = { census_files: ["data/raw/rpc/census-2000-01-02.jsonl"] };
    const { container } = render(<ChainView chain={ch} kmN={765} />);
    const t = container.querySelector(".population")!.textContent!;
    expect(t).toContain("census of 2000-01-02");
    expect(t).toContain("4,321 mints");
    expect(t).toContain("pilot tokens included");
    expect(t).toContain("Kaplan-Meier: 765 tokens");
  });
});
