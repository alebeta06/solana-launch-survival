// /api/check with CHECK_ENABLED unset: 503 { error: "disabled" } before anything is built — no API key read, no CoinGecko
// client (cgFetcher), no rate-limit store, no findings loaded, no fetch. Same body as handleCheck's own first line.
import { afterEach, describe, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({ apiKey: vi.fn(), cgFetcher: vi.fn(), upstashFromEnv: vi.fn(), loadFinding: vi.fn() }));
vi.mock("@/lib/server/coingecko", async (orig) => {
  const m = await orig<typeof import("@/lib/server/coingecko")>();
  return { ...m, apiKey: (...a: []) => { spies.apiKey(); return m.apiKey(...a); },
    cgFetcher: (...a: Parameters<typeof m.cgFetcher>) => { spies.cgFetcher(); return m.cgFetcher(...a); } };
});
vi.mock("@/lib/server/store", async (orig) => {
  const m = await orig<typeof import("@/lib/server/store")>();
  return { ...m, upstashFromEnv: (...a: Parameters<typeof m.upstashFromEnv>) => { spies.upstashFromEnv(); return m.upstashFromEnv(...a); } };
});
vi.mock("@/lib/findings", async (orig) => {
  const m = await orig<typeof import("@/lib/findings")>();
  return { ...m, loadFinding: (...a: Parameters<typeof m.loadFinding>) => { spies.loadFinding(); return m.loadFinding(...a); } };
});

import { POST } from "@/app/api/check/route";
import { handleCheck } from "@/lib/server/check";

const MINT = "2".repeat(43);
const req = (body: unknown) => new Request("http://localhost/api/check", { method: "POST", body: JSON.stringify(body) });

describe("/api/check with CHECK_ENABLED unset", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); for (const s of Object.values(spies)) s.mockClear(); });

  for (const [what, env] of [["no key, no store", {}],
    ["key and store present", { COINGECKO_API_KEY: "FAKE-disabled-key", UPSTASH_REDIS_REST_URL: "https://example.invalid", UPSTASH_REDIS_REST_TOKEN: "FAKE-token" }]] as const)
    it(`503 disabled, nothing built (${what})`, async () => {
      vi.stubEnv("CHECK_ENABLED", undefined as unknown as string);
      delete process.env.CHECK_ENABLED;
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      const fetchSpy = vi.spyOn(globalThis, "fetch");
      const r = await POST(req({ mint: MINT }));
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: "disabled", message: "The live check is disabled." });
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(spies.apiKey).not.toHaveBeenCalled();
      expect(spies.cgFetcher).not.toHaveBeenCalled();
      expect(spies.upstashFromEnv).not.toHaveBeenCalled();
      expect(spies.loadFinding).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

  it("same answer as handleCheck when disabled (one message, two places)", async () => {
    const h = await handleCheck({ mint: MINT }, "ip", { enabled: false, key: null, store: null, cg: async () => ({ ok: false, status: 0 }), km: null, now: Date.now, log: () => {} });
    delete process.env.CHECK_ENABLED;
    const r = await POST(req({ mint: MINT }));
    expect([r.status, await r.json()]).toEqual([h.http, h.body]);
  });
});
