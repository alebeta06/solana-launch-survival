// @vitest-environment jsdom
// CoinGecko attribution appears exactly once per rendered route: in the site footer, or at the foot of an embed.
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

afterEach(cleanup);
const SITE: Array<[string, () => ReactElement]> = [
  ["/", Overview], ["/launchpads", Launchpads], ["/signals", Signals], ["/obvious-vs-correct", ObviousVsCorrect],
  ["/check", Check], ["/methodology", Methodology],
];
const EMBEDS = ["km", "megafilter-by-age", "reserve-vs-activity"];
const count = (el: ReactElement) => render(el).container.querySelectorAll(".attribution").length;

for (const [label, dir] of [["fixtures", path.join(import.meta.dirname, "fixtures")], ["no findings", fs.mkdtempSync(path.join(os.tmpdir(), "findings-none-"))]] as const) {
  describe(`one attribution per route (${label})`, () => {
    const prev = process.env.FINDINGS_DIR;
    beforeAll(() => { process.env.FINDINGS_DIR = dir; });
    afterAll(() => { if (prev === undefined) delete process.env.FINDINGS_DIR; else process.env.FINDINGS_DIR = prev; });
    for (const [route, Page] of SITE)
      it(route, () => expect(count(<SiteLayout><Page /></SiteLayout>)).toBe(1));
    for (const chart of EMBEDS)
      it(`/embed/${chart}`, async () => expect(count(await Embed({ params: Promise.resolve({ chart }) }))).toBe(1));
  });
}
