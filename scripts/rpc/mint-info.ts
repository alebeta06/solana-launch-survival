// One getAccountInfo(jsonParsed) on a mint via the budgeted Helius client (scope rpc). Prints the parsed SPL mint fields.
// Usage: tsx scripts/rpc/mint-info.ts <mint> [meta|contrast]
import { createHeliusClient, type RpcQuestion } from "../lib/helius.js";

const [mint, q = "meta"] = process.argv.slice(2);
if (!mint || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw new Error("usage: mint-info.ts <base58 mint> [meta|contrast]");
const client = createHeliusClient();
try {
  const r = await client.callWithEvidence<any>("getAccountInfo", [mint, { encoding: "jsonParsed" }], q as RpcQuestion);
  const v = r.result?.value;
  const info = v?.data?.parsed?.info;
  console.log(JSON.stringify({ request: r.request, rawFile: r.rawFile, slot: r.result?.context?.slot, owner: v?.owner ?? null,
    type: v?.data?.parsed?.type ?? null, mintAuthority: info?.mintAuthority ?? null, freezeAuthority: info?.freezeAuthority ?? null,
    supply: info?.supply ?? null, decimals: info?.decimals ?? null, isInitialized: info?.isInitialized ?? null,
    extensions: info?.extensions?.map((e: any) => e.extension) ?? null }, null, 2));
} finally {
  client.close();
  console.log("rpc ledger usage:", JSON.stringify(client.usage()));
}
