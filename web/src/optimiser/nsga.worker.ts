// Runs NSGA-II off the main thread and posts every generation, so the front can be drawn as it forms.
// A short pause between generations keeps the animation readable (the engine itself is very fast).
import { applyAssumptions, type Assumptions } from "../engine/assumptions";
import { catalog } from "../engine/catalog";
import type { ReadinessMode, Scenario } from "../engine/types";
import { nsga2 } from "./nsga";

export interface NsgaRequest { base: Scenario; assumptions: Assumptions; pop: number; gens: number; seed: number; strict: boolean; readiness: ReadinessMode; pauseMs: number }

self.onmessage = async (e: MessageEvent<NsgaRequest>) => {
  const q = e.data;
  const cat = applyAssumptions(structuredClone(catalog), q.assumptions);
  const t0 = performance.now();
  for (const g of nsga2(q.base, cat, q)) {
    postMessage({ ...g, ms: performance.now() - t0 });
    await new Promise((r) => setTimeout(r, q.pauseMs));
  }
  postMessage({ done: true });
};
