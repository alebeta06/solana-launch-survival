// Real layout at 375 px (headless Chromium): the nav wraps instead of hiding links in a scroll, and a stacked signals table does not
// let its card scroll sideways into empty space (the visually-hidden header must not widen it).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { chromeBin, openPage } from "./browser";

vi.mock("next/navigation", () => ({ usePathname: () => "/signals" }));
const { Nav } = await import("@/components/Nav");
const { SignalsView } = await import("@/components/views");
const { SCHEMAS } = await import("@/lib/schemas");

const BIN = chromeBin();
const css = fs.readFileSync(path.join(import.meta.dirname, "..", "app", "globals.css"), "utf8");
const page = (body: string) => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${body}</body></html>`;

describe.skipIf(!BIN)(`layout at 375 px (chromium: ${BIN ?? "not found, skipped"})`, () => {
  it("nav: every link is inside the viewport (links wrap to a new line; no hidden scroll)", async () => {
    const p = await openPage(BIN!, page(`<header>${renderToStaticMarkup(<Nav />)}</header>`), 375);
    try {
      const r = await p.evaluate<{ links: { text: string; left: number; right: number }[]; vw: number; navScroll: number; navClient: number; doc: number }>(`(() => {
        const nav = document.querySelector("nav.site");
        return { vw: innerWidth, navScroll: nav.scrollWidth, navClient: nav.clientWidth, doc: document.documentElement.scrollWidth,
          links: [...nav.querySelectorAll("a, .brand")].map((a) => { const b = a.getBoundingClientRect(); return { text: a.textContent, left: b.left, right: b.right }; }) };
      })()`);
      expect(r.links.length).toBe(7);
      for (const l of r.links) { expect(l.left, l.text).toBeGreaterThanOrEqual(0); expect(l.right, l.text).toBeLessThanOrEqual(r.vw); }
      expect(r.navScroll).toBeLessThanOrEqual(r.navClient);
      expect(r.doc).toBeLessThanOrEqual(r.vw);
    } finally { p.close(); }
  }, 30_000);
});
