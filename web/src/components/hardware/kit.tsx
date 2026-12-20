// Shared materials for the hardware models. Every material belongs to one budget line
// (compute, solar, radiators...), so hovering a line in the results lights up all of its
// pieces at once, and dims the rest, without rebuilding any geometry.
import { createContext, useContext, useEffect, useMemo } from "react";
import * as THREE from "three";
import { filamentWinding, flightCard, shieldTexture, carbonWeave, brushedRoughness, plumeFalloff, mliHeight, mliTexture, radiatorHeight, radiatorTexture, solarBackTexture, solarHeight, solarRoughness, solarTexture, pcbTexture, rackSide, trayTexture, opticalLabel, opticalWindow } from "../textures";

export interface MatDef {
  vertexColors?: boolean;
  color?: string;
  metalness?: number;
  roughness?: number;
  map?: () => THREE.Texture;
  roughnessMap?: () => THREE.Texture;
  emissiveMap?: () => THREE.Texture;
  /** Transparency falloff (unlit materials: thruster plume). */
  alphaMap?: () => THREE.Texture;
  /** Relief from a greyscale texture (wrinkled blankets, coolant tubes, cell gaps). */
  bumpMap?: () => THREE.Texture;
  bumpScale?: number;
  /** Cover glass: a clear coat over the base (solar cells). */
  clearcoat?: number;
  envMapIntensity?: number;
  clearcoatRoughness?: number;
  /** Closed thin boxes (blankets, panels): draw front faces only, so the far face never shows through. */
  front?: boolean;
  emissive?: string | [number, number, number];
  emissiveIntensity?: number;
  /** texture repeats along u and v */
  repeat?: [number, number];
  opacity?: number;
  /** unlit (glowing apertures, plumes) */
  basic?: boolean;
  additive?: boolean;
}

interface Entry { k: string; m: THREE.Material; c?: THREE.Color; e?: THREE.Color; ei: number; em: THREE.Texture | null }

const HL = new THREE.Color("#39c6ff");

export class Kit {
  private entries = new Map<string, Entry>();
  private highlight: string | null = null;

  /** One material per (budget line, look, texture repeat), created on first use. */
  get(k: string, id: string, d: MatDef): THREE.Material {
    const rep = d.repeat ? `${d.repeat[0].toFixed(2)}x${d.repeat[1].toFixed(2)}` : "";
    const key = `${k}|${id}|${rep}`;
    const hit = this.entries.get(key);
    if (hit) return hit.m;
    const tex = (f?: () => THREE.Texture) => {
      if (!f) return null;
      const t = f().clone();
      const r = d.repeat ?? [1, 1];
      t.repeat.set(Math.max(0.05, r[0]), Math.max(0.05, r[1]));
      t.needsUpdate = true;
      return t;
    };
    let m: THREE.Material;
    if (d.basic) {
      m = new THREE.MeshBasicMaterial({
        color: new THREE.Color(...((Array.isArray(d.emissive) ? d.emissive : [1, 1, 1]) as [number, number, number])),
        alphaMap: tex(d.alphaMap),
        toneMapped: false,
        transparent: d.opacity !== undefined || d.additive,
        opacity: d.opacity ?? 1,
        blending: d.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: !d.additive,
        side: THREE.DoubleSide,
      });
    } else {
      const params: THREE.MeshStandardMaterialParameters = {
        vertexColors: d.vertexColors ?? false,
        color: d.color ?? "#cccccc",
        map: tex(d.map),
        roughnessMap: tex(d.roughnessMap),
        emissiveMap: tex(d.emissiveMap),
        bumpMap: tex(d.bumpMap),
        bumpScale: d.bumpScale ?? 1,
        emissive: typeof d.emissive === "string" ? new THREE.Color(d.emissive) : Array.isArray(d.emissive) ? new THREE.Color(...d.emissive) : new THREE.Color(0, 0, 0),
        emissiveIntensity: d.emissiveIntensity ?? 0,
        metalness: d.metalness ?? 0.3,
        roughness: d.roughness ?? 0.6,
        side: d.front ? THREE.FrontSide : THREE.DoubleSide,
        envMapIntensity: d.envMapIntensity ?? 0.9,
        transparent: d.opacity !== undefined,
        opacity: d.opacity ?? 1,
      };
      m = d.clearcoat
        ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: d.clearcoat, clearcoatRoughness: d.clearcoatRoughness ?? 0.05 })
        : new THREE.MeshStandardMaterial(params);
    }
    const std = m as THREE.MeshStandardMaterial;
    const e: Entry = { k, m, c: (m as THREE.MeshBasicMaterial).color?.clone(), e: std.emissive?.clone(), ei: std.emissiveIntensity ?? 0, em: std.emissiveMap ?? null };
    this.entries.set(key, e);
    this.paint(e);
    return m;
  }

  // Hover only changes uniforms (colours, intensities): never transparency, maps or anything else
  // that would make three.js compile new shaders for every material at once, which stalls weaker
  // GPUs (black frames) and re-sorts instanced meshes (flicker). The rest is darkened, not hidden.
  private paint(x: Entry) {
    const on = this.highlight === x.k;
    const dim = this.highlight !== null && !on;
    const std = x.m as THREE.MeshStandardMaterial;
    const col = (x.m as THREE.MeshBasicMaterial).color;
    if (col && x.c) col.copy(x.c).multiplyScalar(dim ? 0.3 : 1);
    if (std.isMeshStandardMaterial && x.e) {
      std.emissive.copy(on ? HL : x.e);
      std.emissiveIntensity = on ? (x.em ? 3 : 0.9) : dim ? x.ei * 0.3 : x.ei;
    }
  }

  setHighlight(h: string | null) {
    if (h === this.highlight) return;
    this.highlight = h;
    this.entries.forEach((x) => this.paint(x));
  }

  dispose() {
    this.entries.forEach(({ m }) => {
      const s = m as THREE.MeshStandardMaterial;
      s.map?.dispose();
      s.alphaMap?.dispose();
      s.roughnessMap?.dispose();
      s.emissiveMap?.dispose();
      s.bumpMap?.dispose();
      m.dispose();
    });
    this.entries.clear();
  }
}

const KitContext = createContext<Kit | null>(null);
export const KitProvider = KitContext.Provider;
/** Inside a scope, every material answers to the scope (e.g. one station module) instead of its budget line. */
const ScopeContext = createContext<string | null>(null);
export const KitScope = ScopeContext.Provider;
export const useScope = () => useContext(ScopeContext);

export function useKit(highlight: string | null) {
  const kit = useMemo(() => new Kit(), []);
  useEffect(() => kit.setHighlight(highlight), [kit, highlight]);
  useEffect(() => () => kit.dispose(), [kit]);
  return kit;
}

/** Material of budget line `k` with look `id` (see LOOKS). */
export function useMat(k: string, id: keyof typeof LOOKS, repeat?: [number, number]) {
  const kit = useContext(KitContext)!;
  const scope = useContext(ScopeContext);
  return kit.get(scope ?? k, id, repeat ? { ...LOOKS[id], repeat } : LOOKS[id]);
}

/** Looks of real flight and datacenter hardware. */
function rackFace(kind:"compute"|"switch"|"power"):MatDef {
  return {map:()=>trayTexture(kind),emissiveMap:()=>trayTexture(kind,"led"),emissive:"#ffffff",
    emissiveIntensity:1.55,bumpMap:()=>trayTexture(kind,"height"),bumpScale:0.22,
    metalness:0.44,roughness:0.39,color:"#ffffff"};
}

export const LOOKS = {
  loom: { vertexColors:true, color:"#ffffff", metalness:0.29, roughness:0.47 },
  winding: { map:filamentWinding, color:"#ffffff",metalness:0.43,roughness:0.31 },
  distCard: { map:()=>flightCard(true),color:"#ffffff",metalness:0.45,roughness:0.36 },
  obcCard: { map:()=>flightCard(false),color:"#ffffff",metalness:0.43,roughness:0.37 },
  graphite: { color:"#252832",metalness:0.31,roughness:0.48 },
  satin: { color:"#c5cbd1",metalness:0.51,roughness:0.41 },
  opticalWindow: { color:"#ffffff",map:opticalWindow,metalness:0.27,roughness:0.13,
    clearcoat:0.88,clearcoatRoughness:0.085,envMapIntensity:1.15 },
  opticalLabel: { color:"#ffffff",map:opticalLabel,metalness:0.08,roughness:0.65 },
  aluminium: { color: "#b9bfc8", metalness: 0.85, roughness: 0.42, roughnessMap: brushedRoughness },
  anodised: { color: "#3a3f48", metalness: 0.6, roughness: 0.58, roughnessMap: brushedRoughness },
  darkMetal: { color: "#1d2026", metalness: 0.7, roughness: 0.52, roughnessMap: brushedRoughness },
  steel: { color: "#8b929e", metalness: 0.9, roughness: 0.4, roughnessMap: brushedRoughness },
  copper: { color: "#c77b4a", metalness: 1, roughness: 0.28 },
  gold: { color: "#d4a640", metalness: 1, roughness: 0.25 },
  whitePaint: { color: "#eef1f5", metalness: 0.02, roughness: 0.6 },
  carbon: { map: carbonWeave, color: "#f5f6fb", metalness: 0.16, roughness: 0.41, repeat:[3,6] },
  shield: { map: shieldTexture, metalness: 0.24, roughness: 0.52 },
  ceramic: { color: "#f3efe6", metalness: 0, roughness: 0.85 },
  pcb: { map:pcbTexture, color:"#ffffff", metalness:0.23, roughness:0.47 },
  coldBlue: { color: "#3f86d8", metalness: 0.3, roughness: 0.45 },
  hotRed: { color: "#d4553c", metalness: 0.3, roughness: 0.45 },
  hoseGrey: { color: "#7a808a", metalness: 0.2, roughness: 0.7 },
  harness: { color: "#2a2b2e", metalness: 0.1, roughness: 0.8 },
  harnessOrange: { color: "#d97a2b", metalness: 0.1, roughness: 0.7 },
  glass: { color: "#1a2333", metalness: 0.9, roughness: 0.08 },
  batteryCase: { color: "#5a616d", metalness: 0.55, roughness: 0.5 },
  // Cover glass over the cells: a clear coat that catches the sun, satin metal under it.
  solarCells: { map: solarTexture, roughnessMap: solarRoughness, bumpMap: solarHeight, bumpScale: 0.035, clearcoat: 0.22, clearcoatRoughness: 0.33, envMapIntensity: 0.46, metalness: 0.2, roughness: 1, color: "#e1e9ff", front: true },
  // At overview distances a pixel covers many cells. Use the filtered colour
  // with a single broad specular lobe instead of sampling relief and glass.
  solarOverview: { map: solarTexture, color: "#e1e9ff", metalness: 0.2, roughness: 0.43, envMapIntensity: 0.46, front: true },
  solarBusbar: { color: "#b57950", metalness: 0.58, roughness: 0.54, envMapIntensity: 0.45 },
  blanketTape: { color:"#b3915b", metalness:0.36, roughness:0.54 },
  solarBack: { map: solarBackTexture, metalness: 0.15, roughness: 0.6, color: "#ffffff", front: true },
  // Z-93 white paint is a matte, almost perfectly diffuse coating.
  radiatorPanel: { map: radiatorTexture, bumpMap: radiatorHeight, bumpScale: 2, metalness: 0, roughness: 0.82, color: "#ffffff", front: true },
  mli: { map: mliTexture, bumpMap: mliHeight, bumpScale: 0.64, metalness: 0.9, roughness: 0.35, color: "#ffffff" },
  mliSilver: { map: () => mliTexture(true), bumpMap: mliHeight, bumpScale: 0.64, metalness: 0.87, roughness: 0.34, color: "#f7f9ff" },
  trayCompute:rackFace("compute"),
  traySwitch:rackFace("switch"),
  trayPower:rackFace("power"),
  rackSide:{map:rackSide,metalness:0.52,roughness:0.48,color:"#ffffff"},
  ledBlue: { basic: true, emissive: [0.3, 1.4, 3] },
  ledGreen: { basic: true, emissive: [0.3, 2.4, 1.1] },
  discharge: { basic:true,emissive:[.32,.82,1],opacity:.88 },
  blueAnodised: { color:"#285486",metalness:.63,roughness:.43 },
  plume: { basic: true, additive: true, emissive: [0.9, 0.45, 2.2], opacity: 0.22, alphaMap: plumeFalloff },
} satisfies Record<string, MatDef & { repeat?: [number, number] }>;
