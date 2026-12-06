import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/check/route";
import { isMint } from "@/lib/mint";

const req = (body: unknown) =>
  new Request("http://localhost/api/check", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

describe("mint validation", () => {
  it("accepts base58 of 32–44 chars", () => {
    expect(isMint("1".repeat(32))).toBe(true);
    expect(isMint("z".repeat(44))).toBe(true);
  });
  it("rejects wrong length or non-base58 characters", () => {
    for (const s of ["1".repeat(31), "1".repeat(45), "0".repeat(40), "O".repeat(40), "I".repeat(40), "l".repeat(40), "", 42, null])
      expect(isMint(s)).toBe(false);
  });
});

describe("POST /api/check (the route, wired to process.env)", () => {
  const MINT = "2".repeat(43);
  afterEach(() => vi.unstubAllEnvs());
  const env = (e: Record<string, string>) => {
    for (const k of ["CHECK_ENABLED", "COINGECKO_API_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"])
      vi.stubEnv(k, e[k] ?? "");
  };
  it("off by default: CHECK_ENABLED unset → 503 disabled, even with a valid mint and a key", async () => {
    env({ COINGECKO_API_KEY: "FAKE-route-key-1" });
    const r = await POST(req({ mint: MINT }));
    expect([r.status, (await r.json()).error]).toEqual([503, "disabled"]);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
  it("enabled: 400 on invalid JSON and on an invalid mint", async () => {
    env({ CHECK_ENABLED: "1" });
    expect((await POST(req("{"))).status).toBe(400);
    expect((await POST(req({ mint: "not-a-mint" }))).status).toBe(400);
  });
  it("enabled without the key → 503 not_configured", async () => {
    env({ CHECK_ENABLED: "1" });
    expect((await (await POST(req({ mint: MINT }))).json()).error).toBe("not_configured");
  });
  it("enabled with the key but without Upstash → 503 disabled (fail-closed), never in-memory, key not exposed", async () => {
    env({ CHECK_ENABLED: "1", COINGECKO_API_KEY: "FAKE-route-key-1" });
    const r = await POST(req({ mint: MINT }));
    const j = await r.json();
    expect([r.status, j.error]).toEqual([503, "disabled"]);
    expect(JSON.stringify(j)).not.toContain("FAKE-route-key-1");
  });
  it("CHECK_ENABLED must be exactly 1", async () => {
    env({ CHECK_ENABLED: "true", COINGECKO_API_KEY: "FAKE-route-key-1" });
    expect((await (await POST(req({ mint: MINT }))).json()).error).toBe("disabled");
  });
});
