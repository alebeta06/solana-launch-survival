// Stage 4 (docs/pipeline-plan.md § a): hourly volume series of a token. Pure, no I/O.
//
// h = 0 is the hourly candle that contains the CURVE pool's pool_created_at (deathOf's convention, src/survival/death.ts).
// Candles are [ts (start of the hour, s), open, high, low, close, volume_usd].
// - curve: candles up to the hour of completed_at, INCLUDED (all of them if not graduated);
// - destination: candles from the hour of completed_at, INCLUDED; in that hour curve and destination add up;
// - extra pools (token as base, neither curve nor destination): all candles;
// - curve volume AFTER the completion hour is not tradable liquidity (rug-radar lesson): excluded, counted apart;
// - lastObservedHour = last complete hour before the token's earliest OHLCV request − margin (h index; −1 = none yet).
// Nothing is dropped silently: every excluded dollar lands in one of the `excluded_usd` buckets.

export const H = 3600;
export type Candle = readonly number[];

export interface SeriesInput {
  /** pool_created_at of the curve pool (ISO). */
  createdAt: string;
  /** launchpad_details.completed_at (ISO) when graduated, else null. */
  completedAt: string | null;
  curve: readonly Candle[];
  /** null when not graduated (or the destination's OHLCV is not known). */
  destination: readonly Candle[] | null;
  extras: readonly (readonly Candle[])[];
  /** Earliest OHLCV request of the token, epoch seconds. */
  fetchedAt: number;
  marginH?: number;
}

export interface Series {
  /** epoch seconds of h = 0 */
  h0: number;
  lastObservedHour: number;
  /** volume by hour, index 0..lastObservedHour (length lastObservedHour + 1) */
  volumes: number[];
  /** hour index of the completion (null if not graduated) */
  completion_hour: number | null;
  excluded_usd: {
    curve_after_completion: number;
    destination_before_completion: number;
    before_h0: number;
    after_last_observed: number;
  };
  candles: { curve: number; destination: number; extra: number };
}

const hourOf = (sec: number) => Math.floor(sec / H) * H;

export function buildSeries(x: SeriesInput): Series {
  const created = Date.parse(x.createdAt) / 1000;
  if (!Number.isFinite(created)) throw new RangeError(`bad createdAt: ${x.createdAt}`);
  if (!Number.isFinite(x.fetchedAt)) throw new RangeError(`bad fetchedAt: ${x.fetchedAt}`);
  const comp = x.completedAt === null ? null : Date.parse(x.completedAt) / 1000;
  if (comp !== null && !Number.isFinite(comp)) throw new RangeError(`bad completedAt: ${x.completedAt}`);
  if (comp === null && x.destination !== null) throw new Error("destination candles without completed_at");
  const h0 = hourOf(created);
  const lastObservedHour = Math.max(-1, (hourOf(x.fetchedAt) - H - h0) / H - (x.marginH ?? 0));
  const volumes = new Array<number>(lastObservedHour + 1).fill(0);
  const ex = { curve_after_completion: 0, destination_before_completion: 0, before_h0: 0, after_last_observed: 0 };
  const compHour = comp === null ? null : hourOf(comp);

  const add = (c: Candle) => {
    const ts = c[0]!, usd = Number(c[5]) || 0;
    if (ts % H !== 0) throw new RangeError(`candle not on an hour boundary: ${ts}`);
    if (usd < 0) throw new RangeError(`negative volume at ${ts}`);
    const i = (ts - h0) / H;
    if (i < 0) ex.before_h0 += usd;
    else if (i > lastObservedHour) ex.after_last_observed += usd;
    else volumes[i]! += usd;
  };
  for (const c of x.curve) {
    if (compHour !== null && c[0]! > compHour) ex.curve_after_completion += Number(c[5]) || 0;
    else add(c);
  }
  for (const c of x.destination ?? []) {
    if (c[0]! < compHour!) ex.destination_before_completion += Number(c[5]) || 0;
    else add(c);
  }
  for (const list of x.extras) for (const c of list) add(c);
  return {
    h0, lastObservedHour, volumes, completion_hour: compHour === null ? null : (compHour - h0) / H, excluded_usd: ex,
    candles: { curve: x.curve.length, destination: x.destination?.length ?? 0, extra: x.extras.reduce((s, l) => s + l.length, 0) },
  };
}
