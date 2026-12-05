// Server-only loader for data/findings/*.json. Missing or invalid file → "sin dato" in the UI (never a fallback value).
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { SCHEMAS, type FindingName, type FindingOf } from "./schemas";

export type Loaded<K extends FindingName> =
  | { status: "ok"; data: FindingOf<K> }
  | { status: "missing" }
  | { status: "invalid"; error: string };

/** Same resolution as scripts/check-no-synthetic.mjs: FINDINGS_DIR (relative to web/) or ../data/findings. */
export function findingsDir(): string {
  // Read at build time only (static pages): keep Turbopack from tracing the whole repo.
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.FINDINGS_DIR ?? "../data/findings");
}

export function loadFinding<K extends FindingName>(name: K, dir = findingsDir()): Loaded<K> {
  const file = path.join(dir, `${name}.json`);
  if (!fs.existsSync(file)) return { status: "missing" };
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return { status: "invalid", error: `JSON: ${String(e)}` }; }
  const r = SCHEMAS[name].safeParse(raw);
  if (!r.success) return { status: "invalid", error: r.error.message };
  if (r.data.meta.synthetic && process.env.NODE_ENV === "production")
    throw new Error(`${file} is synthetic: synthetic fixtures must never be published`);
  return { status: "ok", data: r.data as FindingOf<K> };
}

export const dataOf = <K extends FindingName>(l: Loaded<K>): FindingOf<K> | null => (l.status === "ok" ? l.data : null);

/** Banner state, from the files actually loaded. */
export function datasetState(dir = findingsDir()) {
  const metas = (Object.keys(SCHEMAS) as FindingName[]).map((k) => dataOf(loadFinding(k, dir))?.meta).filter((m) => m !== undefined);
  const frozen = metas.map((m) => m.snapshot?.frozen_at).filter((x): x is string => !!x).sort();
  return { synthetic: metas.some((m) => m.synthetic), frozenAt: frozen.length ? frozen[0]! : null, loaded: metas.length };
}
