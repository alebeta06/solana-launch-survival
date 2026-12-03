// Synthetic tests with known answers for the death rule (src/survival/death.ts). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deathOf } from "../src/survival/death.js";

/** Hourly series of `len` hours with the given {hour: usd} entries, the rest 0. */
const series = (len: number, entries: Record<number, number>) => {
  const v = new Array<number>(len).fill(0);
  for (const [h, x] of Object.entries(entries)) v[Number(h)] = x;
  return v;
};
const range = (from: number, to: number, usd: number) =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, usd]));

test("single $50 buy in hour 0 → dead, T = 1", () => {
  assert.deepEqual(deathOf(series(200, { 0: 50 }), 199), { status: "dead", T: 1, h_star: 0, revivals: 0 });
});

test("single $5 buy → dead, T = 0 (never sustained; h* = virtual creation hour −1)", () => {
  assert.deepEqual(deathOf(series(200, { 0: 5 }), 199), { status: "dead", T: 0, h_star: -1, revivals: 0 });
});

test("real activity until hour 30, then $5/day drip for 10 days → dead, T = 31", () => {
  const drip = Object.fromEntries(Array.from({ length: 10 }, (_, k) => [30 + 24 * (k + 1), 5]));
  const r = deathOf(series(400, { ...range(0, 30, 100), ...drip }), 399);
  assert.deepEqual(r, { status: "dead", T: 31, h_star: 30, revivals: 0 });
});

test("activity, 72 h of silence, activity again → dead at the first run, revivals ≥ 1", () => {
  const r = deathOf(series(300, { ...range(0, 5, 100), ...range(78, 80, 100) }), 299);
  assert.equal(r.status, "dead");
  assert.equal(r.T, 6);
  assert.equal(r.h_star, 5);
  assert.ok(r.revivals >= 1);
  assert.equal(r.revivals, 3);
});

test("activity until 20 h before the last observed hour → censored at the end of the last observed hour", () => {
  assert.deepEqual(deathOf(series(100, range(0, 79, 100)), 99), { status: "censored", T: 100, h_star: 79, revivals: 0 });
});

test("boundary: exactly 48 h of observed silence → dead; 47 h → censored", () => {
  const v = series(100, range(0, 9, 100));
  assert.deepEqual(deathOf(v, 9 + 48), { status: "dead", T: 10, h_star: 9, revivals: 0 });
  assert.deepEqual(deathOf(v, 9 + 47), { status: "censored", T: 57, h_star: 9, revivals: 0 });
});

test("$10 spread over 10 hours of $1 → sustained (at the 10th hour)", () => {
  assert.deepEqual(deathOf(series(200, range(0, 9, 1)), 199), { status: "dead", T: 10, h_star: 9, revivals: 0 });
});

test("$9.99 → not sustained (dead at T = 0)", () => {
  assert.deepEqual(deathOf(series(200, { 0: 9.99 }), 199).T, 0);
  // $8 in 8 hours of $1 plus $1.99 in the 9th: total $9.99 in 24 h.
  assert.deepEqual(deathOf(series(200, { ...range(0, 7, 1), 8: 1.99 }), 199), { status: "dead", T: 0, h_star: -1, revivals: 0 });
});

test("24 h window is h−23..h: $5 at h0 + $5 at h23 sustains; $5 at h0 + $5 at h24 does not", () => {
  assert.equal(deathOf(series(200, { 0: 5, 23: 5 }), 199).h_star, 23);
  assert.equal(deathOf(series(200, { 0: 5, 24: 5 }), 199).h_star, -1);
});

test("an hour below $1 is never sustained, even inside a $10+ window", () => {
  // $50 at h0 (sustained), then $0.50 at h1: h1 has a $50.50 window but volume < $1.
  assert.deepEqual(deathOf(series(200, { 0: 50, 1: 0.5 }), 199), { status: "dead", T: 1, h_star: 0, revivals: 0 });
});

test("gaps of ≤ 48 h between sustained hours keep the token alive; the first gap > 48 h decides h*", () => {
  // Sustained at 0, 48 (gap 48: still alive), 97 (gap 49: dead after 48).
  const r = deathOf(series(300, { 0: 50, 48: 50, 97: 50 }), 299);
  assert.deepEqual(r, { status: "dead", T: 49, h_star: 48, revivals: 1 });
});

test("hours after lastObservedHour are ignored", () => {
  assert.deepEqual(deathOf(series(300, { 0: 50, 200: 50 }), 100), { status: "dead", T: 1, h_star: 0, revivals: 0 });
});

test("virtual creation hour: no activity and 48 h observed → dead, T = 0", () => {
  assert.deepEqual(deathOf(series(48, {}), 47), { status: "dead", T: 0, h_star: -1, revivals: 0 });
});

test("virtual creation hour: no activity and 20 h observed → censored, T = 20", () => {
  assert.deepEqual(deathOf(series(20, {}), 19), { status: "censored", T: 20, h_star: -1, revivals: 0 });
});

test("virtual creation hour: no activity and 47 h observed → censored, T = 47 (boundary)", () => {
  assert.deepEqual(deathOf(series(47, {}), 46), { status: "censored", T: 47, h_star: -1, revivals: 0 });
});

test("first sustained hour at 60 → dead, T = 0, and that activity counts as revival", () => {
  const r = deathOf(series(200, { 60: 50 }), 199);
  assert.equal(r.status, "dead");
  assert.equal(r.T, 0);
  assert.equal(r.h_star, -1);
  assert.ok(r.revivals >= 1);
});

test("first sustained hour at 48 → dead, T = 0 (gap from the virtual hour is 49 h)", () => {
  assert.deepEqual(deathOf(series(200, { 48: 50 }), 199), { status: "dead", T: 0, h_star: -1, revivals: 1 });
});

test("first sustained hour at 47 → normal rule (gap from the virtual hour is 48 h): h* = 47, T = 48", () => {
  const r = deathOf(series(200, { 47: 50 }), 199);
  assert.ok(r.h_star >= 47);
  assert.deepEqual(r, { status: "dead", T: 48, h_star: 47, revivals: 0 });
});

test("input validation: bad lastObservedHour or volumes throw", () => {
  assert.throws(() => deathOf([1], -1), RangeError);
  assert.throws(() => deathOf([1], 1.5), RangeError);
  assert.throws(() => deathOf([-1], 0), RangeError);
  assert.throws(() => deathOf([Number.NaN], 0), RangeError);
});
