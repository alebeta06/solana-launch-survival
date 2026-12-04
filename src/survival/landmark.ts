// Landmark analysis for P2 (pure). Keeps the tokens still alive at the landmark L (default 1 h) and moves the time
// origin to L. Alive at L = dead with T > L, or censored with T > L (convention of deathOf / km.ts).
// A death at T = L happened at the landmark: it is NOT alive after L and is excluded.

import type { SurvObs } from "./km.js";

export const LANDMARK_H = 1;

export function landmark<O extends SurvObs>(obs: readonly O[], L = LANDMARK_H): O[] {
  return obs.filter((o) => o.T > L).map((o) => ({ ...o, T: o.T - L }));
}
