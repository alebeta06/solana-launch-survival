// Death rule for a token (pure, no I/O). Decided 2026-12-03; see CLAUDE.md → "Definición de 'vivo'".
//
// Hours are counted from the creation hour (h = 0 is the hourly candle that contains pool_created_at).
// - SUSTAINED hour h: volume[h] ≥ $1 AND the volume of the 24 h ending at h (h−23..h, rolling) ≥ $10.
// - h* = the FIRST sustained hour not followed by any other sustained hour in the next 48 h (h*+1..h*+48).
//   DEATH at T = h* + 1.
// - If h*+1..h*+48 is not fully observed (h* + 48 > lastObservedHour), the token is CENSORED at
//   T = lastObservedHour (the last observed hour; the caller already subtracts the stability margin).
// - No sustained hour at all → DEAD at T = 0.
// - A sustained hour after h* + 48 is a REVIVAL: T does not change; revivals = number of such hours.

export const ACTIVE_HOUR_USD = 1;
export const SUSTAIN_WINDOW_H = 24;
export const SUSTAIN_USD = 10;
export const QUIET_H = 48;

export interface DeathResult {
  status: "dead" | "censored";
  T: number;
  h_star: number | null;
  revivals: number;
}

/**
 * @param volumes hourly USD volume indexed from the creation hour; indices beyond its length count as 0.
 * @param lastObservedHour last fully observed hour index (inclusive), already net of the stability margin.
 */
export function deathOf(volumes: ArrayLike<number>, lastObservedHour: number): DeathResult {
  if (!Number.isInteger(lastObservedHour) || lastObservedHour < 0)
    throw new RangeError(`lastObservedHour must be an integer ≥ 0, got ${lastObservedHour}`);
  const n = lastObservedHour + 1;
  const v = new Float64Array(n);
  for (let h = 0; h < n && h < volumes.length; h++) {
    const x = volumes[h]!;
    if (!Number.isFinite(x) || x < 0) throw new RangeError(`volume at hour ${h} must be finite and ≥ 0, got ${x}`);
    v[h] = x;
  }

  // Sustained hours. The 24 h sum (h−23..h) is summed directly, not kept as a running total,
  // so floating-point drift cannot move a value across the $10 boundary.
  const sustained: number[] = [];
  for (let h = 0; h < n; h++) {
    if (v[h]! < ACTIVE_HOUR_USD) continue;
    let sum = 0;
    for (let k = Math.max(0, h - SUSTAIN_WINDOW_H + 1); k <= h; k++) sum += v[k]!;
    if (sum >= SUSTAIN_USD) sustained.push(h);
  }
  if (sustained.length === 0) return { status: "dead", T: 0, h_star: null, revivals: 0 };

  // h*: first sustained hour whose next sustained hour (if any) is more than 48 h later.
  for (let i = 0; i < sustained.length; i++) {
    const s = sustained[i]!;
    const next = sustained[i + 1];
    if (next !== undefined && next - s <= QUIET_H) continue;
    if (s + QUIET_H > lastObservedHour) return { status: "censored", T: lastObservedHour, h_star: s, revivals: 0 };
    const revivals = sustained.filter((h) => h > s + QUIET_H).length;
    return { status: "dead", T: s + 1, h_star: s, revivals };
  }
  /* c8 ignore next */
  throw new Error("unreachable");
}
