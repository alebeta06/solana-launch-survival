"use client";
import { useState, type FormEvent } from "react";
import { MINT_RE } from "@/lib/mint";
import { CheckResult } from "./CheckResult";

type Result = { status: number; body: unknown } | null;

/** The API's answer when CHECK_ENABLED is off (route.ts / handleCheck): the form turns itself off instead of leaving a dead button. */
export const isDisabledAnswer = (status: number, body: unknown) =>
  status === 503 && typeof body === "object" && body !== null && (body as { error?: unknown }).error === "disabled";

/** `enabled`: the server's CHECK_ENABLED at render. A 503 "disabled" answer turns the form off too. */
export function CheckForm({ enabled = true }: { enabled?: boolean }) {
  const [mint, setMint] = useState("");
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(!enabled);
  const valid = MINT_RE.test(mint.trim());

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || off) return;
    setBusy(true);
    try {
      const r = await fetch("/api/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint: mint.trim() }) });
      const body = await r.json().catch(() => ({ message: `Error ${r.status}` }));
      if (isDisabledAnswer(r.status, body)) { setOff(true); setResult(null); } else setResult({ status: r.status, body });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="stack">
      <label htmlFor="mint"><strong>Token mint</strong></label>
      <div>
        <input id="mint" value={mint} onChange={(e) => setMint(e.target.value)} size={50} spellCheck={false} autoComplete="off"
          aria-invalid={mint.length > 0 && !valid} disabled={off} />{" "}
        <button type="submit" disabled={off || !valid || busy}>Check</button>
      </div>
      {off && <p role="status" className="nodata" data-check-disabled>The live check is disabled.</p>}
      {!off && mint.length > 0 && !valid && <p className="nodata">A Solana mint is base58, 32–44 characters.</p>}
      {result && <CheckResult http={result.status} body={result.body} />}
    </form>
  );
}
