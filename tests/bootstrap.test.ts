// Cluster (page) bootstrap of KM S(t): wider than Greenwood when clusters are correlated, similar when independent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clusterBootstrapS, rng, type ClusterObs } from "../src/survival/bootstrap.js";
import { kaplanMeier, survivalAt } from "../src/survival/km.js";

const greenwoodWidth = (obs: ClusterObs[], t: number) => { const s = survivalAt(kaplanMeier(obs), obs, t, 1); assert.equal(s.noData, false); return (s as any).upper - (s as any).lower; };
const bootWidth = (obs: ClusterObs[], t: number) => { const [c] = clusterBootstrapS(obs, [t], { B: 1000, seed: 7 }); return c!.upper - c!.lower; };

// 40 pages × 20 tokens. Correlated: a page lives or dies as a whole (each page dies at 1 h with p = 0.5).
function pages(correlated: boolean): ClusterObs[] {
  const r = rng(42), out: ClusterObs[] = [];
  for (let p = 0; p < 40; p++) {
    const pageDies = r() < 0.5;
    for (let k = 0; k < 20; k++) {
      const dies = correlated ? pageDies : r() < 0.5;
      out.push(dies ? { T: 1, event: 1, cluster: `p${p}` } : { T: 100, event: 0, cluster: `p${p}` });
    }
  }
  return out;
}

test("correlated pages: the page bootstrap CI is much wider than Greenwood's", () => {
  const obs = pages(true);
  const g = greenwoodWidth(obs, 1), b = bootWidth(obs, 1);
  assert.ok(b > 2.5 * g, `bootstrap ${b.toFixed(3)} vs Greenwood ${g.toFixed(3)}`);
});

test("independent tokens (pages carry no correlation): bootstrap and Greenwood are similar", () => {
  const obs = pages(false);
  const g = greenwoodWidth(obs, 1), b = bootWidth(obs, 1);
  assert.ok(b / g > 0.75 && b / g < 1.3, `bootstrap ${b.toFixed(3)} vs Greenwood ${g.toFixed(3)}`);
});

test("bootstrap is reproducible with its seed and brackets S", () => {
  const obs = pages(false);
  assert.deepEqual(clusterBootstrapS(obs, [1, 50], { B: 200, seed: 3 }), clusterBootstrapS(obs, [1, 50], { B: 200, seed: 3 }));
  const S = survivalAt(kaplanMeier(obs), obs, 1, 1) as { S: number };
  const [c] = clusterBootstrapS(obs, [1], { B: 500, seed: 3 });
  assert.ok(c!.lower <= S.S && S.S <= c!.upper);
});
