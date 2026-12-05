// Builds the app with a sentinel key and checks that nothing key-related reaches the client bundle (.next/static).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB = path.join(import.meta.dirname, "..");
const SENTINEL = "CG-sentinel-must-not-leak-7f3a9c";

function* walk(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

describe("the API key never reaches the client bundle", () => {
  it("next build + scan .next/static", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "findings-build-"));
    const r = spawnSync("npm", ["run", "build"], {
      cwd: WEB, encoding: "utf8",
      env: { ...process.env, COINGECKO_API_KEY: SENTINEL, FINDINGS_DIR: empty, NEXT_TELEMETRY_DISABLED: "1" },
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const files = [...walk(path.join(WEB, ".next/static"))];
    expect(files.length).toBeGreaterThan(0);
    const hits = files.filter((f) => {
      const s = fs.readFileSync(f, "utf8");
      return s.includes(SENTINEL) || s.includes("COINGECKO_API_KEY") || s.includes("pro-api");
    });
    expect(hits).toEqual([]);
  }, 600_000);
});
