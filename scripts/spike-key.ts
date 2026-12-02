// Spike meta: ONE call to GET /key (API usage) through the budgeted client.
import fs from "node:fs";
import { createClient } from "./lib/cg.js";

const client = createClient();
try {
  const usage = await client.get("/key", {}, "meta");
  console.log(JSON.stringify(usage, null, 2));
  const lines = fs.readFileSync(client.ledgerPath, "utf8").trim().split("\n");
  console.log("ledger:", lines.at(-1));
  console.log("ledger usage:", JSON.stringify(client.usage()));
} finally {
  client.close();
}
