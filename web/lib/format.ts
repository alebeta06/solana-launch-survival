// en-US formatting. Every helper returns "no data" for a missing value: nothing is ever filled in.
import { NO_DATA } from "./strings";

/** No-break space (U+00A0) between a figure and its unit, so "7 d" or "24 h" never splits across two lines. */
export const NBSP = "\u00a0";

type Num = number | null | undefined;
const missing = (x: Num): x is null | undefined => x === null || x === undefined || !Number.isFinite(x);

/** 1,234 / 0.05 — or "no data". */
export const num = (x: Num, digits = 0): string =>
  missing(x) ? NO_DATA : new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(x);
/** A proportion in [0, 1] as "60.0%", or "no data". */
export const pct = (x: Num, digits = 1): string => (missing(x) ? NO_DATA : `${num(100 * x, digits)}%`);
/** "k of n", or "no data" when either is missing or n = 0. */
export const kOfN = (k: Num, n: Num): string => (missing(k) || missing(n) || n === 0 ? NO_DATA : `${num(k)} of ${num(n)}`);
/** k / n as a percentage, or "no data". */
export const ratio = (k: Num, n: Num, digits = 1): string => (missing(k) || missing(n) || n === 0 ? NO_DATA : pct(k / n, digits));
/** A count with its share of n: "61 (0.30%)", "0 (0.0%)". One decimal; two when the share is in (0, 1 %), so small shares keep
 *  their size (below 0.005 % it reads 0.00%; k says it is not zero). U+00A0 before the bracket. "no data" when k or n is missing or n = 0. */
export const kPct = (k: Num, n: Num): string =>
  missing(k) || missing(n) || n === 0 ? NO_DATA : `${num(k)}${NBSP}(${pct(k / n, k > 0 && k / n < 0.01 ? 2 : 1)})`;
export const usd = (x: Num): string => (missing(x) ? NO_DATA : `$${num(x)}`);
/** A duration or parameter window, always in hours ("24 h", never "1 d"); the space is U+00A0. */
export const hours = (h: Num, digits = 0): string => (missing(h) ? NO_DATA : `${num(h, Number.isInteger(h) ? 0 : digits || 2)}${NBSP}h`);
/** A survival horizon / axis tick: whole days from 48 h on ("7 d", "14 d"); below that, hours ("1 h", "24 h"). Space: U+00A0. */
export const horizon = (h: Num): string => (missing(h) ? NO_DATA : h >= 48 && h % 24 === 0 ? `${num(h / 24)}${NBSP}d` : hours(h));
/** "YYYY-MM-DD HH:MM" (UTC) from an ISO timestamp, or "no data". */
export const isoMinute = (t: string | null | undefined): string => (t ? `${t.slice(0, 10)} ${t.slice(11, 16)}` : NO_DATA);
/** ISO date (YYYY-MM-DD) from an ISO timestamp. */
export const isoDate = (t: string | null | undefined): string => (t ? t.slice(0, 10) : NO_DATA);
