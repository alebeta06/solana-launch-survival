// POST /api/check { mint } → the token by the study's rule (web/lib/server/check.ts, docs/check-plan.md).
// Off unless CHECK_ENABLED=1; without the key or without Upstash it answers 503 (fail-closed, never in-memory limits).
import { dataOf, loadFinding } from "@/lib/findings";
import { handleCheck } from "@/lib/server/check";
import { apiKey, cgFetcher } from "@/lib/server/coingecko";
import { upstashFromEnv } from "@/lib/server/store";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };
/** Same answer as handleCheck's first line, given before anything is built: no key read, no CoinGecko client, no store, no findings. */
const DISABLED = { http: 503, body: { error: "disabled", message: "The live check is disabled." } } as const;

export async function POST(request: Request): Promise<Response> {
  if (process.env.CHECK_ENABLED !== "1") return Response.json(DISABLED.body, { status: DISABLED.http, headers: NO_STORE });
  let body: unknown = null;
  try { body = await request.json(); } catch { /* handled as an invalid mint */ }
  const key = apiKey();
  // On Vercel, x-forwarded-for is set by the platform: its first entry is the client.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const out = await handleCheck(body, ip, {
    enabled: process.env.CHECK_ENABLED === "1",
    key,
    store: upstashFromEnv(),
    cg: key ? cgFetcher(key) : async () => ({ ok: false, status: 0 }),
    km: dataOf(loadFinding("km")),
    now: Date.now,
    log: (l) => console.log(l),
  });
  return Response.json(out.body, { status: out.http, headers: { ...out.headers, ...NO_STORE } });
}
