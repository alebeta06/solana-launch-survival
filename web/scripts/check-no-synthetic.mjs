// Build guard (runs as `prebuild`): fails if any findings file that the build will publish has "synthetic": true.
// Usage: node scripts/check-no-synthetic.mjs [dir]   (default: same resolution as lib/findings.ts → FINDINGS_DIR or ../data/findings)
// Exit 0 = clean (or no directory yet), 1 = a synthetic file would be published, 2 = unreadable JSON.
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.cwd(), process.argv[2] ?? process.env.FINDINGS_DIR ?? "../data/findings");
if (!fs.existsSync(dir)) {
  console.log(`check-no-synthetic: ${dir} does not exist (the UI will show "sin dato")`);
  process.exit(0);
}
const bad = [];
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) {
    console.error(`check-no-synthetic: ${f} is not valid JSON: ${e}`);
    process.exit(2);
  }
  if (j?.meta?.synthetic === true || j?.synthetic === true) bad.push(f);
}
if (bad.length) {
  console.error(`check-no-synthetic: REFUSED — synthetic fixtures in ${dir}: ${bad.join(", ")}`);
  process.exit(1);
}
console.log(`check-no-synthetic: OK (${dir})`);
