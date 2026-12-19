import { useEffect } from "react";
import { preloadEarth } from "./earth";
import { useGraphics } from "./graphics";
import { ALL_PARTS, warmPart } from "./hardware/models";

const device = typeof navigator === "undefined" ? undefined : navigator as Navigator & {
  connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number;
};

export function canPreload() {
  return !device?.connection?.saveData && !/2g/.test(device?.connection?.effectiveType ?? "");
}
export const smallDevice = (device?.deviceMemory ?? 8) <= 4;

/** One decode job per idle slice. Visible parts can always bypass this queue.
 * Don't spend a metered connection or fill a small device with speculative 8K maps. */
export function useIdleAssets(enabled: boolean, includeEarth = true) {
  const { level, gfx } = useGraphics();
  useEffect(() => {
    if (!enabled || !canPreload()) return;
    const queue: (() => Promise<unknown>)[] = [];
    if (includeEarth) {
      queue.push(() => preloadEarth(2048));
      if (!smallDevice && gfx.earthRes === 4096) queue.push(() => preloadEarth(4096));
    }
    if (level !== "low") {
      for (const name of ALL_PARTS) queue.push(() => warmPart(name, 1));
      if (!smallDevice && level !== "mid") for (const name of ALL_PARTS) queue.push(() => warmPart(name, 0));
    }
    let stopped = false, idle = 0, timer = 0;
    let busy = false;
    function next() {
      if (stopped || busy || !queue.length || document.hidden) return;
      busy = true;
      if (window.requestIdleCallback) idle = window.requestIdleCallback(run, { timeout: 1800 });
      else timer = window.setTimeout(run, 140);
    }
    function run() {
      if (stopped || document.hidden) { busy = false; return; }
      void queue.shift()?.().catch(() => undefined).finally(() => { busy = false; next(); });
    }
    document.addEventListener("visibilitychange", next);
    timer = window.setTimeout(next, 400);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", next);
      window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [enabled, includeEarth, level, gfx]);
}
