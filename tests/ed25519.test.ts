// pda / wallet classification (src/chain/ed25519.ts), no network.
// PDAs: the createProgramAddress vectors of @solana/web3.js's own tests. They are not trusted blindly: each one is
// recomputed here (sha256(seeds ‖ programId ‖ "ProgramDerivedAddress")), so the test also proves they are hash outputs
// that createProgramAddress accepted, i.e. off the curve. Wallets: public keys of ed25519 keypairs made by node:crypto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { base58Decode, isOnCurve, isOnCurveBytes, keyClass } from "../src/chain/ed25519.js";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(b: Uint8Array): string {
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  let s = "";
  while (n > 0n) { s = ALPHABET[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x !== 0) break; s = "1" + s; }
  return s;
}
const pda = (seeds: Uint8Array[], programId: string) =>
  createHash("sha256").update(Buffer.concat([...seeds, base58Decode(programId), Buffer.from("ProgramDerivedAddress")])).digest();

const PROGRAM = "BPFLoader1111111111111111111111111111111111";
const VECTORS: Array<[string, Uint8Array[]]> = [
  ["3gF2KMe9KiC6FNVBmfg9i267aMPvK37FewCip4eGBFcT", [Buffer.from(""), Buffer.from([1])]],
  ["7ytmC1nT1xY4RfxCV2ZgyA7UakC93do5ZdyhdF3EtPj7", [Buffer.from("☉")]],
  ["HwRVBufQ4haG5XSgpspwKtNd3PC9GM9m1196uJW36vds", [Buffer.from("Talking"), Buffer.from("Squirrels")]],
  ["GUs5qLUfsEHkcMB9T38vjr18ypEhRuNWiePW2LoK4E3K", [base58Decode("SeedPubey1111111111111111111111111111111111")]],
];

test("known PDAs (recomputed with sha256 here) are off the curve → 'pda'", () => {
  for (const [addr, seeds] of VECTORS) {
    assert.equal(base58Encode(pda(seeds, PROGRAM)), addr, `vector ${addr} does not recompute`);
    assert.equal(isOnCurve(addr), false, addr);
    assert.equal(keyClass(addr), "pda");
  }
});

test("public keys of real ed25519 keypairs are on the curve → 'wallet'", () => {
  for (let i = 0; i < 50; i++) {
    const der = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
    const raw = der.subarray(der.length - 32); // SPKI for ed25519 = 12-byte header + 32-byte key
    const addr = base58Encode(raw);
    assert.deepEqual(base58Decode(addr), Uint8Array.from(raw));
    assert.equal(keyClass(addr), "wallet", addr);
  }
});

test("random 32-byte strings: about half on the curve (sanity), and the y ≥ p encoding is rejected", () => {
  let on = 0;
  for (let i = 0; i < 400; i++) if (isOnCurveBytes(createHash("sha256").update(`seed-${i}`).digest())) on++;
  assert.ok(on > 140 && on < 260, `on-curve share out of range: ${on}/400`);
  const yp = new Uint8Array(32).fill(0xff); yp[31] = 0x7f; // y = 2^255 − 1 ≥ p
  assert.equal(isOnCurveBytes(yp), false);
});

test("base58: leading '1's are zero bytes; invalid characters throw; wrong length throws", () => {
  assert.equal(base58Decode("11111111111111111111111111111111").length, 32);
  assert.throws(() => base58Decode("0OIl"), /invalid character/);
  assert.throws(() => isOnCurve("3gF2KMe9"), /expected 32 bytes/);
});
