// Census helpers (scripts/rpc/lib/census-lib.ts), no network: exact maximumFee and the union of census files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extSummary, parseRawExact, unionCensus } from "../scripts/rpc/lib/census-lib.js";

const U64_MAX = "18446744073709551615";
const raw = (older: string, newer: string) => `{"jsonrpc":"2.0","result":{"context":{"slot":1},"value":[{"data":{"parsed":{"info":{
  "extensions":[{"extension":"transferFeeConfig","state":{"newerTransferFee":{"epoch":900,"maximumFee":${newer},"transferFeeBasisPoints":200},
  "olderTransferFee":{"epoch":800,"maximumFee":${older},"transferFeeBasisPoints":200},"transferFeeConfigAuthority":"A","withdrawWithheldAuthority":"W","withheldAmount":5}}]}}}}]},"id":1}`;
const tf = (text: string) => extSummary(parseRawExact(text).result.value[0].data.parsed.info.extensions[0]) as any;

test("maximumFee stays exact (u64 max and others), as a string; a plain JSON.parse would round it", () => {
  const e = tf(raw(U64_MAX, "1000000000000000"));
  assert.equal(e.olderMaximumFee, U64_MAX);
  assert.equal(e.newerMaximumFee, "1000000000000000");
  assert.equal(tf(raw("9007199254740993", "0")).olderMaximumFee, "9007199254740993"); // 2^53 + 1: not representable as a double
  assert.notEqual(String(JSON.parse(raw(U64_MAX, "0")).result.value[0].data.parsed.info.extensions[0].state.olderTransferFee.maximumFee), U64_MAX);
  assert.deepEqual([e.olderBps, e.newerBps, e.configAuthority, e.withdrawAuthority], [200, 200, "A", "W"]);
  assert.equal(parseRawExact(raw("1", "2")).result.value[0].data.parsed.info.extensions[0].state.withheldAmount, 5); // other numbers untouched
});

test("maximumFee missing → null; other extensions unchanged", () => {
  const e = extSummary({ extension: "transferFeeConfig", state: {} }) as any;
  assert.equal(e.newerMaximumFee, null);
  assert.deepEqual(extSummary({ extension: "transferHook", state: { programId: "P", authority: "H" } }), { extension: "transferHook", programId: "P", authority: "H" });
});

const row = (mint: string, over: Record<string, unknown> = {}) => ({ mint, dex: "meteora-dbc", exists: true, program: "spl-token-2022",
  mintAuthority: null, freezeAuthority: null, extensions: [{ extension: "transferFeeConfig", newerBps: 100, newerMaximumFee: 1.8446744073709552e19 }], ...over });

test("union: one row per mint, the OLDEST read kept whatever the argument order; repeats counted", () => {
  const u = unionCensus([
    { day: "2026-12-07", rows: [row("B"), row("A", { program: "LATER" })] },
    { day: "2026-12-04", rows: [row("A"), row("C")] },
  ]);
  assert.equal(u.rows.length, 3);
  const a = u.rows.find((r) => r.mint === "A");
  assert.equal(a.census_day, "2026-12-04");
  assert.equal(a.program, "spl-token-2022");
  assert.equal(u.duplicates, 1);
  assert.deepEqual(u.conflicts, [{ mint: "A", kept_day: "2026-12-04", other_day: "2026-12-07" }]);
});

test("union: a repeat that differs only in maximumFee (rounded number vs exact string) is not a conflict", () => {
  const exact = row("A", { extensions: [{ extension: "transferFeeConfig", newerBps: 100, newerMaximumFee: U64_MAX, olderMaximumFee: U64_MAX }] });
  const u = unionCensus([{ day: "2026-12-04", rows: [row("A")] }, { day: "2026-12-07", rows: [exact] }]);
  assert.equal(u.duplicates, 1);
  assert.deepEqual(u.conflicts, []);
  assert.equal(u.rows[0].census_day, "2026-12-04");
});

test("union: no files → empty; a repeat inside one file keeps its first line", () => {
  assert.deepEqual(unionCensus([]), { rows: [], duplicates: 0, conflicts: [] });
  const u = unionCensus([{ day: "2026-12-04", rows: [row("A"), row("A", { exists: false })] }]);
  assert.equal(u.rows[0].exists, true);
  assert.equal(u.conflicts.length, 1);
});
