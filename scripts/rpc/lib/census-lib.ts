// Pure helpers of the on-chain census (no network, no fs): exact parsing of the raw getMultipleAccounts text,
// the per-extension summary stored in census-<day>.jsonl, and the union of several census files.

/**
 * JSON.parse of a raw getMultipleAccounts answer keeping every `maximumFee` EXACT, as a decimal string. jsonParsed sends
 * it as a JSON number (u64): a plain JSON.parse rounds anything above 2^53 (u64 max becomes 18446744073709552000).
 * Uses the reviver's source text (Node ≥ 21).
 */
export function parseRawExact(text: string): any {
  return JSON.parse(text, function (this: unknown, key: string, value: unknown, ctx?: { source?: string }) {
    if (key === "maximumFee" && typeof value === "number") {
      if (!ctx?.source || !/^\d+$/.test(ctx.source)) throw new Error(`maximumFee: no exact source text (${String(ctx?.source)})`);
      return ctx.source;
    }
    return value;
  });
}

/** Key configuration of each extension; tokenMetadata/metadataPointer keep only their authorities. maximumFee as string. */
export function extSummary(e: { extension: string; state?: any }) {
  const s = e.state ?? {};
  const fee = (x: unknown) => (x === null || x === undefined ? null : String(x));
  switch (e.extension) {
    case "permanentDelegate": return { extension: e.extension, delegate: s.delegate ?? null };
    case "transferHook": return { extension: e.extension, programId: s.programId ?? null, authority: s.authority ?? null };
    case "transferFeeConfig": return { extension: e.extension,
      olderBps: s.olderTransferFee?.transferFeeBasisPoints ?? null, newerBps: s.newerTransferFee?.transferFeeBasisPoints ?? null,
      olderMaximumFee: fee(s.olderTransferFee?.maximumFee), newerMaximumFee: fee(s.newerTransferFee?.maximumFee),
      configAuthority: s.transferFeeConfigAuthority ?? null, withdrawAuthority: s.withdrawWithheldAuthority ?? null };
    case "mintCloseAuthority": return { extension: e.extension, closeAuthority: s.closeAuthority ?? null };
    case "defaultAccountState": return { extension: e.extension, accountState: s.accountState ?? null };
    case "tokenMetadata": return { extension: e.extension, updateAuthority: s.updateAuthority ?? null };
    case "metadataPointer": return { extension: e.extension, authority: s.authority ?? null, metadataAddress: s.metadataAddress ?? null };
    default: return { extension: e.extension, state: s };
  }
}

export interface CensusFile { day: string; rows: any[] }

/** What must agree between two reads of the same mint (maximumFee excluded: old rows store it rounded, new ones exact). */
const comparable = (r: any) => JSON.stringify({ exists: r.exists, program: r.program ?? null, mintAuthority: r.mintAuthority ?? null,
  freezeAuthority: r.freezeAuthority ?? null, dex: r.dex,
  extensions: (r.extensions ?? []).map(({ newerMaximumFee: _n, olderMaximumFee: _o, ...e }: any) => e) });

/**
 * Union of census files, one row per mint: the OLDEST read is kept (files ordered by day; within a file, the first line).
 * Repeats are counted, and listed when the later read disagrees on anything but maximumFee.
 */
export function unionCensus(files: CensusFile[]) {
  const sorted = [...files].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const byMint = new Map<string, any>();
  let duplicates = 0;
  const conflicts: { mint: string; kept_day: string; other_day: string }[] = [];
  for (const f of sorted) for (const r of f.rows) {
    const prev = byMint.get(r.mint);
    if (!prev) { byMint.set(r.mint, { ...r, census_day: f.day }); continue; }
    duplicates++;
    if (comparable(prev) !== comparable(r)) conflicts.push({ mint: r.mint, kept_day: prev.census_day, other_day: f.day });
  }
  return { rows: [...byMint.values()], duplicates, conflicts };
}
