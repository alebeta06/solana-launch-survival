// A Solana mint address: base58 (no 0, O, I, l), 32–44 characters.
export const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isMint = (s: unknown): s is string => typeof s === "string" && MINT_RE.test(s);
