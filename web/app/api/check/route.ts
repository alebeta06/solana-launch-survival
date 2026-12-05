// POST /api/check { mint } → the token's launchpad, age, sustained hours and position on its launchpad's KM curve.
// Today: input validation + a 501 stub. No call to CoinGecko yet.
import { isMint } from "@/lib/mint";
import { apiKey } from "@/lib/server/coingecko";

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "JSON inválido" }, { status: 400 }); }
  const mint = (body as { mint?: unknown } | null)?.mint;
  if (!isMint(mint)) return Response.json({ error: "mint inválido: base58, de 32 a 44 caracteres" }, { status: 400 });

  // TODO(cache): cache per mint for 5 min (key = mint), so repeated checks do not spend the `demo` budget.
  // TODO(rate-limit): limit per IP (e.g. sliding window keyed by x-forwarded-for) before any upstream call.
  // TODO(upstream): with apiKey() → GET {CG_BASE}/onchain/networks/solana/tokens/{mint}/pools (header x-cg-pro-api-key),
  //   pools/multi for launchpad_details, OHLCV hour → deathOf; attribution in the response; budget scope `demo`.
  // TODO(no-key): without a key, answer from the frozen snapshot only if the mint is in it; otherwise say so.
  const configured = apiKey() !== null;
  return Response.json({ status: "pendiente", mint, configured }, { status: 501 });
}
