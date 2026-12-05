import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadFinding } from "@/lib/findings";

const WEB = path.join(import.meta.dirname, "..");
const FIX = path.join(import.meta.dirname, "fixtures");
const guard = (dir: string) => spawnSync(process.execPath, ["scripts/check-no-synthetic.mjs", dir], { cwd: WEB, encoding: "utf8" });

describe("build guard: synthetic fixtures never reach a published build", () => {
  it("rejects the synthetic fixtures directory", () => {
    const r = guard(FIX);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("REFUSED");
  });
  it("rejects a directory with a single synthetic file among real ones", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "findings-mixed-"));
    fs.writeFileSync(path.join(dir, "chain.json"), JSON.stringify({ meta: { synthetic: false } }));
    fs.copyFileSync(path.join(FIX, "km.json"), path.join(dir, "km.json"));
    expect(guard(dir).status).toBe(1);
  });
  it("accepts a directory without synthetic files, and a missing directory", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "findings-clean-"));
    fs.writeFileSync(path.join(dir, "km.json"), JSON.stringify({ meta: { synthetic: false } }));
    expect(guard(dir).status).toBe(0);
    expect(guard(path.join(dir, "does-not-exist")).status).toBe(0);
  });
  it("runs as prebuild", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(WEB, "package.json"), "utf8"));
    expect(pkg.scripts.prebuild).toBe("node scripts/check-no-synthetic.mjs");
  });
  it("the loader refuses synthetic data in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    try { expect(() => loadFinding("km", FIX)).toThrow(/synthetic/); } finally { vi.unstubAllEnvs(); }
  });
});
