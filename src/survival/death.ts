// Death rule for a token (pure, no I/O). Decided 2026-12-03 (revised the same day: virtual creation hour and
// end-of-hour time convention; censoring corrected 2026-12-04); see CLAUDE.md → "Definición de 'vivo'".
//
// Hours are counted from the creation hour (h = 0 is the hourly candle that contains pool_created_at).
// Time convention: END of the hour, so T = k means "after hour k−1 ends".
// - SUSTAINED hour h: volume[h] ≥ $1 AND the volume of the 24 h ending at h (h−23..h, rolling) ≥ $10.
// - The creation is a VIRTUAL sustained hour at h = −1, under the same rule.
// - h* = the FIRST sustained hour (virtual one included) not followed by any other sustained hour in the next
//   48 h (h*+1..h*+48). DEATH at T = h* + 1. With h* = −1 (no sustained hour in 0..47): DEAD at T = 0.
// - CENSORING (corrected 2026-12-13, administrative): every token that is not an event is censored at
//   C = lastObservedHour − 48, the last hour at which every token's state is decided (its own download − 48 h). A token
//   that is not dead has h* + 48 > lastObservedHour, so h* > C and its true T > C: "alive through C" always holds. The
//   censoring time depends only on the age at download, never on the token's activity. (Before 13-dic tokens were censored
//   at T = h*, their last sustained hour: informative, the censored ones were those that had just gone quiet. That rule
//   survives only as a sensitivity variant: lastSustainedCensoring.) An event at T = C + 1 (h* = C) is valid.
//   If C < 0 (fewer than 48 h observed) and the token is not dead: status "not_followed_48h", T = null; out of KM and
//   counted apart. (The caller already subtracts the stability margin.)
// - A sustained hour after h* + 48 is a REVIVAL: T does not change; revivals = number of such hours.

export const ACTIVE_HOUR_USD = 1;
export const SUSTAIN_WINDOW_H = 24;
export const SUSTAIN_USD = 10;
export const QUIET_H = 48;

export interface DeathResult {
  status: "dead" | "censored" | "not_followed_48h";
  /** null only for "not_followed_48h" */
  T: number | null;
  /** −1 = the virtual creation hour (no real sustained hour in 0..47). */
  h_star: number;
  revivals: number;
}

/**
 * Real sustained hours (the virtual creation hour NOT included), in 0..lastObservedHour.
 * @param volumes hourly USD volume indexed from the creation hour; indices beyond its length count as 0.
 * @param lastObservedHour last fully observed hour index (inclusive), already net of the stability margin.
 */
export function sustainedHours(volumes: ArrayLike<number>, lastObservedHour: number, sustainUsd = SUSTAIN_USD): number[] {
  if (!Number.isInteger(lastObservedHour) || lastObservedHour < 0)
    throw new RangeError(`lastObservedHour must be an integer ≥ 0, got ${lastObservedHour}`);
  if (!(Number.isFinite(sustainUsd) && sustainUsd > 0)) throw new RangeError(`sustainUsd must be > 0, got ${sustainUsd}`);
  const n = lastObservedHour + 1;
  const v = new Float64Array(n);
  for (let h = 0; h < n && h < volumes.length; h++) {
    const x = volumes[h]!;
    if (!Number.isFinite(x) || x < 0) throw new RangeError(`volume at hour ${h} must be finite and ≥ 0, got ${x}`);
    v[h] = x;
  }
  // The 24 h sum (h−23..h) is summed directly, not kept as a running total,
  // so floating-point drift cannot move a value across the $10 boundary.
  const out: number[] = [];
  for (let h = 0; h < n; h++) {
    if (v[h]! < ACTIVE_HOUR_USD) continue;
    let sum = 0;
    for (let k = Math.max(0, h - SUSTAIN_WINDOW_H + 1); k <= h; k++) sum += v[k]!;
    if (sum >= sustainUsd) out.push(h);
  }
  return out;
}

/** "Active now": some sustained hour (deathOf's definition) in the last QUIET_H observed hours. Never changes T. */
export function activeNow(sustained: readonly number[], lastObservedHour: number): boolean {
  return sustained.some((h) => h > lastObservedHour - QUIET_H && h <= lastObservedHour);
}

/**
 * @param volumes hourly USD volume indexed from the creation hour; indices beyond its length count as 0.
 * @param lastObservedHour last fully observed hour index (inclusive), already net of the stability margin.
 * @param sustainUsd 24 h volume a sustained hour needs (X; default $10, the main rule; $100 is the sensitivity variant).
 */
export function deathOf(volumes: ArrayLike<number>, lastObservedHour: number, sustainUsd = SUSTAIN_USD): DeathResult {
  const sustained: number[] = [-1, ...sustainedHours(volumes, lastObservedHour, sustainUsd)]; // −1: virtual sustained hour, the creation

  // h*: first sustained hour whose next sustained hour (if any) is more than 48 h later.
  for (let i = 0; i < sustained.length; i++) {
    const s = sustained[i]!;
    const next = sustained[i + 1];
    if (next !== undefined && next - s <= QUIET_H) continue;
    if (s + QUIET_H > lastObservedHour) {
      const C = lastObservedHour - QUIET_H;
      return C < 0 ? { status: "not_followed_48h", T: null, h_star: s, revivals: 0 } : { status: "censored", T: C, h_star: s, revivals: 0 };
    }
    const revivals = sustained.filter((h) => h > s + QUIET_H).length;
    return { status: "dead", T: s + 1, h_star: s, revivals };
  }
  /* c8 ignore next */
  throw new Error("unreachable");
}

/**
 * The rule before 13-dic, kept ONLY as a sensitivity variant (km.json): a token that is not dead is censored at its last sustained
 * hour, T = h*; with h* = −1 it is "no_info" (out of KM). Informative: the censored tokens are the ones that went quiet.
 * Derived from deathOf's result alone (the death condition is the same in both rules).
 */
export function lastSustainedCensoring(r: Pick<DeathResult, "status" | "T" | "h_star">): { status: "dead" | "censored" | "no_info"; T: number | null } {
  if (r.status === "dead") return { status: "dead", T: r.T };
  return r.h_star === -1 ? { status: "no_info", T: null } : { status: "censored", T: r.h_star };
}
