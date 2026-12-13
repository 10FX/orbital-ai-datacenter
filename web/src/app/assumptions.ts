// The visitor's global assumptions (Assumptions sheet in the header), kept in this browser and
// applied to the live catalogue on every app page. The landing page keeps the published figures.
import { useEffect, useState } from "react";
import { catalog } from "../engine/catalog";
import { applyAssumptions, KNOBS, type Assumptions } from "../engine/assumptions";

const KEY = "orbital.assumptions.v1";
const EVENT = "orbital-assumptions";
const bases = new WeakMap<object, Record<string, number>>();
let live: Assumptions = {};

export function loadAssumptions(): Assumptions {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Assumptions;
    const out: Assumptions = {};
    for (const k of KNOBS) {
      const v = raw[k.id];
      if (typeof v === "number" && Number.isFinite(v) && v >= k.min && v <= k.max) out[k.id] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/** Applies the stored assumptions to the live catalogue (once at start-up, on app pages). */
export function initAssumptions() {
  live = loadAssumptions();
  applyAssumptions(catalog, live, bases);
}

export function setAssumptions(a: Assumptions) {
  live = Object.fromEntries(Object.entries(a).filter(([, v]) => Math.abs(v - 1) > 1e-6));
  applyAssumptions(catalog, live, bases);
  try {
    localStorage.setItem(KEY, JSON.stringify(live));
  } catch {
    /* blocked storage: the change lasts for this page only */
  }
  window.dispatchEvent(new Event(EVENT));
}

export const getAssumptions = (): Assumptions => live;
export const changedCount = (a: Assumptions = live) => KNOBS.filter((k) => Math.abs((a[k.id] ?? 1) - 1) > 1e-6).length;

/** A number that changes whenever the assumptions do (to recompute or remount what depends on them). */
export function useAssumptionsVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const on = () => setV((x) => x + 1);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return v;
}
