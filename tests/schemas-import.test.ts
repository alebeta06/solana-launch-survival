// The pipeline validates its output with the SAME zod schemas as the web: imported from web/lib/schemas.ts.
// zod is not a root dependency; it must resolve from web/node_modules (next to the imported file).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { SCHEMAS } from "../web/lib/schemas.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("tsx imports web/lib/schemas.ts from the root and zod resolves from web/node_modules", () => {
  const resolved = createRequire(path.join(ROOT, "web/lib/schemas.ts")).resolve("zod");
  assert.ok(resolved.startsWith(path.join(ROOT, "web/node_modules")), resolved);
  assert.deepEqual(Object.keys(SCHEMAS).sort(), ["chain", "km", "naive", "signals"]);
});

test("the imported schemas accept the web fixtures and reject a broken file", () => {
  for (const name of Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[]) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, "web/tests/fixtures", `${name}.json`), "utf8"));
    assert.equal(SCHEMAS[name].safeParse(json).success, true, name);
  }
  assert.equal(SCHEMAS.km.safeParse({ kind: "km" }).success, false);
});
