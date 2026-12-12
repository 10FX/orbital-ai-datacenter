// Detailed parts modelled in Blender (web/blender/build_parts.py), loaded as meshopt-compressed GLB.
// Each GLB material is named "<budget line>|<look>": it is swapped for the shared kit material,
// so hovering still lights the part and every look is edited in one place (kit.tsx LOOKS).
// Graphics level decides the detail: Low keeps the primitives (nothing downloaded), Mid loads
// lod1, High and Ultra lod0. Until a model has arrived, the primitive version is drawn.
import { useEffect, useState, type ReactNode } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { useGraphics, type Level } from "../graphics";
import { LOOKS, useMat } from "./kit";
import { Hov } from "./parts";

export const ALL_PARTS = ["hall", "cmg", "wheel", "laser", "battery", "sada", "pump", "dish", "gputray", "astronaut"] as const;
export type PartName = (typeof ALL_PARTS)[number];

interface Piece { geometry: THREE.BufferGeometry; k: string; look: string; own: THREE.Material }

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<Piece[]>>();
const ready = new Map<string, Piece[]>();

function load(url: string): Promise<Piece[]> {
  let p = cache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then((gltf) => {
      const out: Piece[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        // Bake the node transform so every piece shares the part's origin.
        const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        const own = mesh.material as THREE.Material;
        const [k, look] = (own.name || "_|").split("|");
        out.push({ geometry, k, look, own });
      });
      ready.set(url, out);
      return out;
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

const lodOf = (level: Level) => (level === "low" ? null : level === "mid" ? 1 : 0);
const urlOf = (name: PartName, lod: number) => `${import.meta.env.BASE_URL}models/${name}.lod${lod}.glb`;

/** The pieces of a part at the current graphics level, or null (Low, still loading, or failed). */
export function usePart(name: PartName): Piece[] | null {
  const { level } = useGraphics();
  const lod = lodOf(level);
  const url = lod === null ? null : urlOf(name, lod);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!url || ready.has(url)) return;
    let live = true;
    load(url).then(() => live && bump((n) => n + 1), () => undefined);
    return () => {
      live = false;
    };
  }, [url]);
  return url ? ready.get(url) ?? null : null;
}

function KitPiece({ p }: { p: Piece }) {
  const m = useMat(p.k, (p.look in LOOKS ? p.look : "aluminium") as keyof typeof LOOKS);
  return <mesh geometry={p.geometry} material={m} />;
}

/**
 * A Blender part, or `fallback` (the primitive version) while it loads and on Low.
 * `extra` gives the hover text per budget line; pieces of one line share one hover group.
 */
export function Model({ name, extra = {}, fallback, scale }: { name: PartName; extra?: Record<string, string>; fallback: ReactNode; scale?: [number, number, number] }) {
  const pieces = usePart(name);
  if (!pieces) return <>{fallback}</>;
  const byKey = new Map<string, Piece[]>();
  pieces.forEach((p) => byKey.set(p.k, [...(byKey.get(p.k) ?? []), p]));
  return (
    <group scale={scale}>
      {[...byKey].map(([k, ps]) =>
        k === "_" ? (
          ps.map((p, i) => <mesh key={`_${i}`} geometry={p.geometry} material={p.own} />)
        ) : (
          <Hov key={k} k={k} extra={extra[k] ?? Object.values(extra)[0] ?? ""}>
            {ps.map((p, i) => <KitPiece key={i} p={p} />)}
          </Hov>
        ),
      )}
    </group>
  );
}

/** Starts downloading parts ahead of time (when a 3D view opens), at the current level. */
export function usePreloadParts(names: readonly PartName[]) {
  const { level } = useGraphics();
  useEffect(() => {
    const lod = lodOf(level);
    if (lod === null) return;
    names.forEach((n) => void load(urlOf(n, lod)).catch(() => undefined));
  }, [level]); // eslint-disable-line react-hooks/exhaustive-deps
}
