// Graphics quality, shared by every 3D view: four levels (low, mid, high, ultra), saved in the
// browser. Until the visitor picks one, the level starts at "high" (desktop) or "mid" (phone)
// and steps down by itself if the frame rate sags. A level the visitor picks is never changed.
// Changing level never rebuilds the scene or moves the camera: only pixel ratio, post-processing,
// shadows, star count, Earth textures and sphere detail follow it.
import { useSyncExternalStore } from "react";
import { isMobile } from "./earth";

export type Level = "low" | "mid" | "high" | "ultra";
export const LEVELS: Level[] = ["low", "mid", "high", "ultra"];

export interface Gfx {
  /** Device pixel ratio range handed to the renderer. */
  dpr: [number, number];
  /** Factor on the screen's pixel ratio before clamping (below 1 renders fewer pixels, above 1 supersamples). */
  ss: number;
  /** Post-processing: none, bloom and tone mapping only, or bloom + vignette + anti-aliasing. */
  post: "none" | "lite" | "full";
  /** Bloom mip levels (wider glow when higher). */
  bloomLevels: number;
  /** MSAA samples in the post-processing chain (0 = SMAA instead, on "full"). */
  msaa: number;
  /** Multiplier on the star count. */
  stars: number;
  /** Earth texture width: 2048 (light set), 4096 or 8192 (NASA Blue Marble, Black Marble, GEBCO relief). */
  earthRes: 2048 | 4096 | 8192;
  /** Earth sphere segments (width, height). */
  earthSeg: [number, number];
  /** Sun shadow map size in pixels (0 = no shadows). */
  shadows: number;
  /** Environment map resolution for reflections on metal and glass. */
  env: number;
}

const TABLE: Record<Level, Gfx> = {
  low: { dpr: [0.75, 1], ss: 0.75, post: "none", bloomLevels: 0, msaa: 0, stars: 0.35, earthRes: 2048, earthSeg: [64, 48], shadows: 0, env: 32 },
  mid: { dpr: [1, 1.25], ss: 1, post: "lite", bloomLevels: 5, msaa: 0, stars: 0.6, earthRes: 2048, earthSeg: [112, 84], shadows: 0, env: 64 },
  high: { dpr: [1, 2], ss: 1, post: "full", bloomLevels: 7, msaa: 0, stars: 1, earthRes: 4096, earthSeg: [160, 120], shadows: 2048, env: 128 },
  ultra: { dpr: [1.5, 3], ss: 1.5, post: "full", bloomLevels: 8, msaa: 4, stars: 1.6, earthRes: 8192, earthSeg: [256, 192], shadows: 4096, env: 256 },
};

const KEY = "orbital.graphics";

function stored(): Level | null {
  try {
    const q = new URLSearchParams(window.location.search).get("gfx");
    if (q && (LEVELS as string[]).includes(q)) return q as Level;
    const v = window.localStorage.getItem(KEY);
    return v && (LEVELS as string[]).includes(v) ? (v as Level) : null;
  } catch {
    return null;
  }
}

const picked = typeof window !== "undefined" ? stored() : null;
let state: { level: Level; auto: boolean } = { level: picked ?? (typeof window !== "undefined" && isMobile() ? "mid" : "high"), auto: picked === null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** The visitor picks a level: saved, and never changed by the frame-rate watchdog. */
export function setLevel(level: Level) {
  state = { level, auto: false };
  try {
    window.localStorage.setItem(KEY, level);
  } catch {
    /* private mode */
  }
  emit();
}

/** Frame rate sagged: step down one level, only while the level is still the automatic one. */
export function stepDown() {
  if (!state.auto) return;
  const i = LEVELS.indexOf(state.level);
  if (i <= 0) return;
  state = { level: LEVELS[i - 1], auto: true };
  emit();
}

export function useGraphics() {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  return { level: s.level, auto: s.auto, gfx: TABLE[s.level] };
}

export const gfxOf = (level: Level) => TABLE[level];

// ---------- frame rate ----------
// Each canvas measures its own frame rate and publishes it here; the HUD of the view shows it.
let fps = 0;
const fpsListeners = new Set<(v: number) => void>();
export function publishFps(v: number) {
  fps = v;
  fpsListeners.forEach((f) => f(v));
}
export function onFps(f: (v: number) => void) {
  fpsListeners.add(f);
  f(fps);
  return () => {
    fpsListeners.delete(f);
  };
}
