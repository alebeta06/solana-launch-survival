// calls-summary.ts: counts ledger lines (attempts) per provider, endpoint and scope; unknown endpoints fail loudly.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { endpointOf, main, summarize } from "../scripts/pipeline/calls-summary.js";

const MINT = "9RHKKDWWdshAVmdf4Vj5AjuDZHok7wno9a2fsLTapump", POOL = "7Fy8K2gbXbMHRoBaUZ3nFT7AbteVDvf5PyqeZncCExdc";

test("endpointOf folds ids and drops the query string", () => {
  assert.equal(endpointOf(`/onchain/networks/solana/pools/${POOL}/ohlcv/hour?limit=1000&before_timestamp=1`), "/onchain/networks/solana/pools/{pool}/ohlcv/hour");
  assert.equal(endpointOf(`/onchain/networks/solana/pools/multi/${POOL},${POOL}`), "/onchain/networks/solana/pools/multi/{pools}");
  assert.equal(endpointOf(`/onchain/networks/solana/tokens/${MINT}/pools?include_inactive_source=true&page=2`), "/onchain/networks/solana/tokens/{mint}/pools");
  assert.equal(endpointOf(`/onchain/networks/solana/tokens/${MINT}/info`), "/onchain/networks/solana/tokens/{mint}/info");
  assert.equal(endpointOf(`/onchain/networks/solana/pools/${POOL}`), "/onchain/networks/solana/pools/{pool}");
  assert.equal(endpointOf("/onchain/pools/megafilter?networks=solana&dexes=pump-fun&page=3"), "/onchain/pools/megafilter");
  assert.equal(endpointOf("/key"), "/key");
  assert.throws(() => endpointOf(`/coins/${MINT}`), /unknown CoinGecko endpoint in a ledger: \/coins\/<id>/);
});

test("summarize: attempts (every line, failures included), 200s, by endpoint and by scope", () => {
  const s = summarize([
    { provider: "coingecko", scope: "spike", lines: [{ path: "/key", status: 200 }, { path: "/onchain/pools/megafilter?page=1", status: 500 }] },
    { provider: "coingecko", scope: "pipeline", lines: [{ path: "/onchain/pools/megafilter?page=2", status: 200 }] },
    { provider: "helius", scope: "rpc", lines: [{ rpc_method: "getMultipleAccounts", status: 200 }, { rpc_method: "getAccountInfo", status: 200 }, { rpc_method: "getMultipleAccounts", status: 0 }] },
  ]);
  assert.deepEqual(s.coingecko, { attempts: 3, ok_200: 2, by_endpoint: { "/onchain/pools/megafilter": 2, "/key": 1 }, by_scope: { spike: 2, pipeline: 1 } });
  assert.deepEqual(s.helius, { attempts: 3, ok_200: 2, by_endpoint: { getMultipleAccounts: 2, getAccountInfo: 1 }, by_scope: { rpc: 3 } });
});

test("main: dry-run writes nothing; --write writes data/findings/calls.json with meta.n = every line", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "calls-"));
  const put = (scope: string, lines: object[]) => { fs.mkdirSync(path.join(root, "data/raw", scope), { recursive: true });
    fs.writeFileSync(path.join(root, "data/raw", scope, "ledger.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n"); };
  put("spike", [{ path: "/key", status: 200 }]);
  put("pipeline", [{ path: "/onchain/pools/megafilter", status: 200 }, { path: "/onchain/pools/megafilter", status: 200 }]);
  put("rpc", [{ rpc_method: "getMultipleAccounts", status: 200 }]);
  const log = console.log; console.log = () => {};
  try {
    main([], root);
    assert.equal(fs.existsSync(path.join(root, "data/findings/calls.json")), false);
    const out = main(["--write"], root, new Date("2026-12-13T00:00:00Z"));
    assert.equal(out.meta.n, 4);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "data/findings/calls.json"), "utf8")), out);
  } finally { console.log = log; }
});
