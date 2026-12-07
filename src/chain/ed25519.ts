// Is a Solana address on the ed25519 curve? Same test as @solana/web3.js PublicKey.isOnCurve (decompress the point,
// RFC 8032 § 5.1.3), with BigInt and no dependencies. On the curve = can be a wallet (a keypair's public key);
// off the curve = a program-derived address (PDA): no private key exists for it.

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Base58 (Bitcoin alphabet) → bytes. Throws on a character outside the alphabet. */
export function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const ch of s) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error(`base58: invalid character ${JSON.stringify(ch)}`);
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
  for (const ch of s) { if (ch !== "1") break; bytes.unshift(0); } // leading '1' = leading zero byte
  return Uint8Array.from(bytes);
}

const P = 2n ** 255n - 19n;
const mod = (a: bigint) => ((a % P) + P) % P;
function pow(b: bigint, e: bigint): bigint {
  let r = 1n; b = mod(b);
  while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; }
  return r;
}
const D = mod(-121665n * pow(121666n, P - 2n));
const SQRT_M1 = pow(2n, (P - 1n) / 4n);

/** 32 bytes, little-endian, top bit = sign of x. True if they decode to a point of the curve. */
export function isOnCurveBytes(b: Uint8Array): boolean {
  if (b.length !== 32) throw new Error(`ed25519: expected 32 bytes, got ${b.length}`);
  const sign = (b[31]! >> 7) & 1;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? b[i]! & 0x7f : b[i]!);
  if (y >= P) return false;
  const y2 = (y * y) % P, u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  let x = mod(u * pow(v, 3n) * pow(u * pow(v, 7n), (P - 5n) / 8n));
  const vx2 = mod(v * x * x);
  if (vx2 === u) { /* root found */ } else if (vx2 === mod(-u)) x = mod(x * SQRT_M1);
  else return false;
  if (x === 0n && sign === 1) return false;
  return true;
}

export const isOnCurve = (address: string): boolean => isOnCurveBytes(base58Decode(address));

/** "wallet" = on the curve (could hold a private key); "pda" = off the curve (program-derived, no private key). */
export const keyClass = (address: string): "wallet" | "pda" => (isOnCurve(address) ? "wallet" : "pda");
