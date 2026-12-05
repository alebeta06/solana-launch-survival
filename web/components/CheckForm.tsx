"use client";
import { useState, type FormEvent } from "react";
import { MINT_RE } from "@/lib/mint";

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
      setResult({ status: r.status, body: await r.json() });
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="mint">Mint del token</label><br />
      <input id="mint" value={mint} onChange={(e) => setMint(e.target.value)} size={48} spellCheck={false} autoComplete="off"
        aria-invalid={mint.length > 0 && !valid} />
      <button type="submit" disabled={!valid || busy}>Comprobar</button>
      {mint.length > 0 && !valid && <p className="nodata">Un mint de Solana es base58, de 32 a 44 caracteres.</p>}
      {result && (
        <p role="status">
          {result.status === 501 ? "Pendiente: la consulta en vivo todavía no está implementada." : `Respuesta ${result.status}`}
        </p>
      )}
    </form>
  );
}
