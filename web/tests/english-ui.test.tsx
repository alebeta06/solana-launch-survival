// @vitest-environment jsdom
// Every text the user sees is in English: the six pages rendered with the fixtures must not show the Spanish words the pipeline
// and the web once used (lote, reserva, curva, destino, Prueba, Ensayo, dic, "no es el estudio"). The internal `lote` field is not
// text: only rendered text and the attributes a user or screen reader gets (aria-label, title, alt) are checked.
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

export const SPANISH = /\b(lotes?|Lotes?|reserva|curva|destino|Prueba|Ensayo|dic|no es el estudio)\b/;

/** Rendered text plus the user-facing attributes, one string. */
export function visibleText(root: HTMLElement): string {
  const attrs = [...root.querySelectorAll("[aria-label],[title],[alt]")]
    .flatMap((e) => ["aria-label", "title", "alt"].map((a) => e.getAttribute(a) ?? ""));
  return [root.textContent ?? "", ...attrs].join("\n");
}

afterEach(cleanup);
const PAGES: Array<[string, () => ReactElement]> = [
  ["/", Overview], ["/launchpads", Launchpads], ["/signals", Signals], ["/obvious-vs-correct", ObviousVsCorrect],
  ["/check", Check], ["/methodology", Methodology],
];

describe("user-visible text is English (fixtures)", () => {
  const prev = process.env.FINDINGS_DIR;
  beforeAll(() => { process.env.FINDINGS_DIR = path.join(import.meta.dirname, "fixtures"); });
  afterAll(() => { if (prev === undefined) delete process.env.FINDINGS_DIR; else process.env.FINDINGS_DIR = prev; });
  for (const [route, Page] of PAGES)
    it(route, () => {
      const text = visibleText(render(<SiteLayout><Page /></SiteLayout>).container);
      expect(text.length).toBeGreaterThan(200);
      expect(text.match(SPANISH)?.[0] ?? null, `${route}: Spanish word in the UI`).toBeNull();
    });
  it("the detector itself catches each word (and not English words that contain it)", () => {
    for (const w of ["Lote 1", "All lotes →", "reserva de la curva", "curva", "destino", "Prueba 6-dic", "Ensayo del kit", "6 dic", "no es el estudio"])
      expect(w, w).toMatch(SPANISH);
    for (const w of ["predicts", "dictionary", "curve reserve", "destination", "Batch 1", "Test sample, Dec 6", "Night-kit rehearsal (not the study)"])
      expect(w, w).not.toMatch(SPANISH);
  });
});

describe("signals page subtitle", () => {
  it("leads with S with and without the signal, its direction, n and period; precision / recall are secondary", () => {
    const p = render(<Signals />).container.querySelector("[data-subtitle]")!;
    expect(p.textContent).toBe("S with and without each signal, its direction, n and period — never an average. Discarded signals are published with their figures.");
  });
});
