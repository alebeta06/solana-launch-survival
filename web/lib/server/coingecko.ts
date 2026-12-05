// Server-only CoinGecko access. The key is read from process.env here and nowhere else; it never reaches the client.
import "server-only";

export const CG_BASE = "https://pro-api.coingecko.com/api/v3";

/** The API key, or null in the no-key mode (frozen snapshot). Never log or return it. */
export function apiKey(): string | null {
  const k = process.env.COINGECKO_API_KEY;
  return k && k.trim() ? k : null;
}
