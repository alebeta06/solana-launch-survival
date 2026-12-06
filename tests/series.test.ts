// Stage 4: union of the hourly series (scripts/pipeline/lib/series.ts) + activity helpers of src/survival/death.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeries, H } from "../scripts/pipeline/lib/series.js";
import { activeNow, deathOf, sustainedHours } from "../src/survival/death.js";

const T0 = Date.parse("2026-12-01T10:00:00Z") / 1000; // h = 0 starts here
const at = (h: number) => T0 + h * H;
const iso = (sec: number) => new Date(sec * 1000).toISOString();
const c = (h: number, usd: number) => [at(h), 1, 1, 1, 1, usd];
const base = { createdAt: iso(T0 + 1234), fetchedAt: at(100) + 600, curve: [], destination: null, completedAt: null, extras: [] };

test("h = 0 is the candle containing pool_created_at; lastObservedHour = last complete hour before the fetch − margin", () => {
  const s = buildSeries({ ...base, curve: [c(0, 5), c(3, 7)] });
  assert.equal(s.h0, T0);
  assert.equal(s.lastObservedHour, 99); // fetch at 100:10 → hour 99 is the last complete one
  assert.equal(s.volumes.length, 100);
  assert.equal(s.volumes[0], 5);
  assert.equal(s.volumes[3], 7);
  assert.equal(buildSeries({ ...base, marginH: 2 }).lastObservedHour, 97);
  assert.equal(buildSeries({ ...base, fetchedAt: T0 + 1800 }).lastObservedHour, -1, "fetched inside hour 0: nothing observed");
});

test("graduation in the middle of an hour: curve up to that hour included, destination from it included, both added", () => {
  const comp = at(5) + 1800; // 5:30
  const s = buildSeries({ ...base, completedAt: iso(comp), curve: [c(4, 10), c(5, 20), c(6, 30)], destination: [c(5, 1), c(6, 2)] });
  assert.equal(s.completion_hour, 5);
  assert.equal(s.volumes[4], 10);
  assert.equal(s.volumes[5], 21, "hour 5 = curve 20 + destination 1");
  assert.equal(s.volumes[6], 2, "curve after the completion hour does not count");
  assert.equal(s.excluded_usd.curve_after_completion, 30, "…and is counted apart");
});

test("curve with volume after completed_at: every later curve candle excluded and summed apart", () => {
  const s = buildSeries({ ...base, completedAt: iso(at(2)), curve: [c(1, 1), c(2, 2), c(3, 4), c(40, 8)], destination: [] });
  assert.deepEqual([s.volumes[1], s.volumes[2], s.volumes[3], s.volumes[40]], [1, 2, 0, 0]);
  assert.equal(s.excluded_usd.curve_after_completion, 12);
});

test("completed_at exactly on an hour boundary: that hour belongs to both curve and destination", () => {
  const s = buildSeries({ ...base, completedAt: iso(at(5)), curve: [c(5, 3)], destination: [c(5, 4)] });
  assert.equal(s.volumes[5], 7);
});

test("destination candles before the completion hour are excluded and counted apart", () => {
  const s = buildSeries({ ...base, completedAt: iso(at(5) + 60), curve: [], destination: [c(4, 9), c(5, 1)] });
  assert.equal(s.volumes[4], 0);
  assert.equal(s.excluded_usd.destination_before_completion, 9);
});

test("extra pool that starts late: all its candles count, from its first one", () => {
  const s = buildSeries({ ...base, curve: [c(0, 50)], extras: [[c(70, 11), c(71, 12)], [c(71, 1)]] });
  assert.equal(s.volumes[70], 11);
  assert.equal(s.volumes[71], 13);
  assert.equal(s.candles.extra, 3);
});

test("token without destination; pool without candles", () => {
  const s = buildSeries({ ...base, curve: [] });
  assert.equal(s.completion_hour, null);
  assert.equal(s.volumes.reduce((a, b) => a + b, 0), 0);
  assert.deepEqual(s.candles, { curve: 0, destination: 0, extra: 0 });
  assert.deepEqual(deathOf(s.volumes, s.lastObservedHour), { status: "dead", T: 0, h_star: -1, revivals: 0 });
  const g = buildSeries({ ...base, completedAt: iso(at(1)), curve: [c(0, 100)], destination: [], extras: [[]] });
  assert.equal(g.volumes[0], 100);
  assert.throws(() => buildSeries({ ...base, destination: [c(1, 1)] }), /without completed_at/);
});

test("candles before h = 0 and after the last observed hour are counted apart, never added", () => {
  const s = buildSeries({ ...base, curve: [c(-1, 5), c(99, 1), c(100, 6)] });
  assert.equal(s.excluded_usd.before_h0, 5);
  assert.equal(s.excluded_usd.after_last_observed, 6);
  assert.equal(s.volumes[99], 1);
});

test("sustainedHours / activeNow: same definition as deathOf, last 48 observed hours", () => {
  const v = new Array(200).fill(0);
  v[0] = 20; v[150] = 20;
  assert.deepEqual(sustainedHours(v, 199), [0, 150]);
  // lastObservedHour 199 → the last 48 observed hours are 152..199
  assert.equal(activeNow([0, 152], 199), true);
  assert.equal(activeNow([0, 151], 199), false);
  assert.equal(activeNow([0, 150], 199), false);
  assert.equal(activeNow([0, 200], 199), false, "an hour not observed yet does not count");
  assert.equal(activeNow([0], 48), false);
  assert.equal(activeNow([1], 48), true);
  const d = deathOf(v, 199);
  assert.deepEqual(d, { status: "dead", T: 1, h_star: 0, revivals: 1 });
});
