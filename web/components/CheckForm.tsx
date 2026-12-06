"use client";
import { useState, type FormEvent } from "react";
import { MINT_RE } from "@/lib/mint";
import { CheckResult } from "./CheckResult";

type Result = { status: number; body: unknown } | null;

export function CheckForm() {
  const [mint, setMint] = useState("");
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const valid = MINT_RE.test(mint.trim());

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      const r = await fetch("/api/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint: mint.trim() }) });
      setResult({ status: r.status, body: await r.json().catch(() => ({ message: `Error ${r.status}` })) });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="stack">
      <label htmlFor="mint"><strong>Token mint</strong></label>
      <div>
        <input id="mint" value={mint} onChange={(e) => setMint(e.target.value)} size={50} spellCheck={false} autoComplete="off"
          aria-invalid={mint.length > 0 && !valid} />{" "}
        <button type="submit" disabled={!valid || busy}>Check</button>
      </div>
      {mint.length > 0 && !valid && <p className="nodata">A Solana mint is base58, 32–44 characters.</p>}
      {result && <CheckResult http={result.status} body={result.body} />}
    </form>
  );
}
