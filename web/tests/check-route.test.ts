import { describe, expect, it } from "vitest";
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

describe("POST /api/check", () => {
  it("400 on invalid JSON", async () => expect((await POST(req("{"))).status).toBe(400));
  it("400 on an invalid mint", async () => expect((await POST(req({ mint: "not-a-mint" }))).status).toBe(400));
  it("501 'pendiente' on a valid mint, without exposing any key", async () => {
    const r = await POST(req({ mint: "2".repeat(43) }));
    expect(r.status).toBe(501);
    const j = await r.json();
    expect(j.status).toBe("pendiente");
    expect(JSON.stringify(j)).not.toMatch(/api[-_]?key|x-cg/i);
  });
});
