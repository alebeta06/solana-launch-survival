// Real layout at 375 px (headless Chromium): the nav wraps instead of hiding links in a scroll, and a stacked signals table does not
// let its card scroll sideways (text in cells that wrap, e.g. "no data / no data" or the 2nd-horizon sentence, breaks lines).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { chromeBin, openPage } from "./browser";

vi.mock("next/navigation", () => ({ usePathname: () => "/signals" }));
const { Nav } = await import("@/components/Nav");
const { KmView, SignalsView } = await import("@/components/views");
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

  it("signals: no stacked table card scrolls sideways (text in wrapping cells breaks lines)", async () => {
    const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "signals.json"), "utf8"));
    const html = renderToStaticMarkup(<main style={{ padding: "0 20px" }}><SignalsView signals={SCHEMAS.signals.parse(raw)} /></main>);
    const p = await openPage(BIN!, page(html), 375);
    try {
      const r = await p.evaluate<{ wraps: { scroll: number; client: number }[]; doc: number; vw: number }>(`(() => ({ vw: innerWidth,
        doc: document.documentElement.scrollWidth,
        wraps: [...document.querySelectorAll("table.stackable")].map((t) => ({ scroll: t.parentElement.scrollWidth, client: t.parentElement.clientWidth })) }))()`);
      expect(r.wraps.length).toBeGreaterThan(0);
      for (const w of r.wraps) expect(w.scroll).toBeLessThanOrEqual(w.client);
      expect(r.doc).toBeLessThanOrEqual(r.vw);
    } finally { p.close(); }
  }, 30_000);

  it("launchpads: the KM cards (a withheld cell on two lines) do not scroll sideways", async () => {
    const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "km.json"), "utf8"));
    const html = renderToStaticMarkup(<main style={{ padding: "0 20px" }}><KmView km={SCHEMAS.km.parse(raw)} /></main>);
    const p = await openPage(BIN!, page(html), 375);
    try {
      const r = await p.evaluate<{ wraps: { scroll: number; client: number }[]; doc: number; vw: number }>(`(() => ({ vw: innerWidth,
        doc: document.documentElement.scrollWidth,
        wraps: [...document.querySelectorAll("table.km")].map((t) => ({ scroll: t.parentElement.scrollWidth, client: t.parentElement.clientWidth })) }))()`);
      expect(r.wraps.length).toBeGreaterThan(0);
      for (const w of r.wraps) expect(w.scroll).toBeLessThanOrEqual(w.client);
      expect(r.doc).toBeLessThanOrEqual(r.vw);
    } finally { p.close(); }
  }, 30_000);
});
