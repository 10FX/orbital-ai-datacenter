// Automatic instancing of the hardware models.
// A big design is made of tens of thousands of small identical pieces (rack posts, fins, bolts,
// scissor arms, thruster parts...). Drawn one mesh each, the CPU spends the frame issuing draw
// calls. Inside <Batch>, every primitive (Box, Cyl, Rod, Blender piece) renders only an empty
// placeholder object and registers itself; <Batch> draws all pieces that share a geometry and a
// material as ONE instanced mesh, with each instance following its placeholder's transform.
// Hover still works: the instance under the pointer is mapped back to its budget line and text.
import type { ThreeEvent } from "@react-three/fiber";
import { useFrame } from "@react-three/fiber";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";

/** What a piece answers when hovered (set by the enclosing <Hov>). */
export interface HovInfo { k: string; extra: string | ((instanceId?: number) => string); scope: string | null }
export const HovInfoContext = createContext<HovInfo | null>(null);

interface Entry {
  obj: Placeholder; hov: HovInfo | null; /** 0 hidden, 1 detailed, 2 light: kept between refreshes for hysteresis */ level: number;
  /** Matrix in the <Batch> root's frame, so the whole batch can move (the Orbit page flies it) without a refresh. */
  local?: THREE.Matrix4;
  dirty?: boolean;
  hidden?: boolean;
}
interface Group { moved?: boolean; key: string; geo: THREE.BufferGeometry; lo: THREE.BufferGeometry | null; mat: THREE.Material; entries: Entry[] }

type Enter = (k: string, extra: string, e: ThreeEvent<PointerEvent>, scope: string | null) => void;

class Store {
  groups = new Map<string, Group>();
  /** Bumped whenever a placeholder may have moved; each mesh refreshes when it sees a new stamp. */
  stamp = 1;
  // All geometry/material batches share one tree. Traverse it once per edit.
  matricesAt = -1;
  structure = 0;
  onStructure: (() => void) | null = null;
  private pending = false;

  add(geo: THREE.BufferGeometry, lo: THREE.BufferGeometry | null, mat: THREE.Material, e: Entry) {
    const key = `${geo.uuid}|${lo?.uuid ?? ""}|${mat.uuid}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = { key, geo, lo, mat, entries: [] }));
    e.obj.batch=g;
    e.obj.entry=e;
    g.entries.push(e);
    this.changed();
    return () => {
      e.obj.batch=undefined;
      e.obj.entry=undefined;
      const i = g!.entries.indexOf(e);
      if (i >= 0) g!.entries.splice(i, 1);
      this.changed();
    };
  }

  /** Coalesces the many add/remove calls of one React commit into one re-render. */
  private changed() {
    this.stamp++;
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      // Empty groups are dropped only here, once the commit is over: a piece removed and added back
      // in the same commit keeps its group (and its mesh), so nothing blinks.
      for (const [k, g] of this.groups) if (!g.entries.length) this.groups.delete(k);
      this.structure++;
      this.onStructure?.();
    });
  }
}

export const BatchContext = createContext<Store | null>(null);

// Shared unit geometries, scaled per instance.
const geoCache = new Map<string, THREE.BufferGeometry>();
export function unitGeometry(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = make()));
  return g;
}

/**
 * Placeholder object: holds a transform but costs nothing per frame. three.js skips it when it
 * updates world matrices (overridden to no-ops) and when it collects things to draw (invisible).
 * <Batch> computes its world matrix itself, only when something changed.
 */
// Animated hardware can move independently of the frozen structural tree.
// Refresh just the moving subtree and signal the affected instance buffers.
export function refreshMotion(node:THREE.Object3D) {
  node.updateWorldMatrix(true,true);
  node.traverse(obj=>{
    if(!(obj instanceof Placeholder) || !obj.entry || !obj.batch) return;
    obj.entry.dirty = true;
    obj.batch.moved = true;
  });
}

class Placeholder extends THREE.Object3D {
  batch?: Group;
  entry?: Entry;
  constructor() {
    super();
    this.visible = false;
    this.matrixAutoUpdate = false;
  }
  override updateMatrixWorld() {}
  override updateWorldMatrix() {}
  /** World matrix from the parent's current one. */
  refresh() {
    this.updateMatrix();
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
  }
}

/**
 * A piece drawn by the enclosing <Batch>: an empty object that carries its transform.
 * `lo` is a lighter version of `geo`, drawn instead when the piece is small on screen.
 */
export function BatchedPiece({ store, geo, lo = null, mat, position, rotation, quaternion, scale }: {
  store: Store; geo: THREE.BufferGeometry; lo?: THREE.BufferGeometry | null; mat: THREE.Material;
  position?: THREE.Vector3Tuple | THREE.Vector3; rotation?: THREE.Vector3Tuple; quaternion?: THREE.Quaternion; scale?: THREE.Vector3Tuple | THREE.Vector3;
}) {
  const obj = useMemo(() => new Placeholder(), []);
  const hov = useContext(HovInfoContext);
  // The hover text may be a new function on every render: update it in place, never re-register.
  const entry = useMemo<Entry>(() => ({ obj, hov, level: 1 }), [obj]);
  entry.hov = hov;
  useLayoutEffect(() => store.add(geo, lo, mat, entry), [store, geo, lo, mat, entry]);
  // Any re-render may have moved it: refresh the instance matrices on the next frame.
  useLayoutEffect(() => {
    store.stamp++;
  });
  return <primitive object={obj} position={position} rotation={rotation} quaternion={quaternion} scale={scale} />;
}

const inv = new THREE.Matrix4();
const wp = new THREE.Vector3();
const camL = new THREE.Vector3();

// Screen-size thresholds, as distance / (bounding radius x scale): beyond LOD_FAR the light
// version is drawn, beyond CULL the piece is under a pixel and is skipped.
const LOD_FAR = 35;
const CULL = 2500;

function makeMesh(geo: THREE.BufferGeometry, mat: THREE.Material, n: number) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
  m.count = 0;
  return m;
}

function BatchMesh({ g, root, store, enter, leave }: { g: Group; root: React.RefObject<THREE.Group | null>; store: Store; enter: Enter | null; leave: () => void }) {
  const n = g.entries.length;
  const hi = useMemo(() => makeMesh(g.geo, g.mat, n), [g.geo, g.mat, n]);
  const lo = useMemo(() => (g.lo ? makeMesh(g.lo, g.mat, n) : null), [g.lo, g.mat, n]);
  useEffect(() => () => {
    hi.dispose();
    lo?.dispose();
  }, [hi, lo]);
  // Which entry each drawn instance is (for hover), per mesh.
  const idx = useRef<{ hi: number[]; lo: number[] }>({ hi: [], lo: [] });
  const last = useRef({ stamp: -1, cam: new THREE.Vector3(Infinity, 0, 0), frame: 0 });
  const radius = useMemo(() => {
    if (!g.geo.boundingSphere) g.geo.computeBoundingSphere();
    return g.geo.boundingSphere?.radius ?? 1;
  }, [g.geo]);
  useFrame(({ camera, gl }) => {
    const L = last.current;
    L.frame++;
    // Placeholders moved: refresh now. Camera moved: re-pick levels a few times a second.
    const moved = L.frame % 8 === 0 && camera.position.distanceToSquared(L.cam) > 1e-4;
    if (L.stamp === store.stamp && !moved && !g.moved) return;
    const r = root.current;
    if (!r || r.parent?.visible === false) return;
    const fresh = L.stamp !== store.stamp;
    if (fresh && store.matricesAt !== store.stamp) {
      r.updateWorldMatrix(true, true);
      store.matricesAt = store.stamp;
    }
    inv.copy(r.matrixWorld).invert();
    const es = g.entries;
    if (fresh || g.moved) for (let i = 0; i < es.length; i++) {
      if (!fresh && !es[i].dirty) continue;
      es[i].dirty=false;
      es[i].hidden=false;
      for(let p=es[i].obj.parent;p && p!==r;p=p.parent){
        if(!p.visible) { es[i].hidden=true; break; }
      }
      es[i].obj.refresh();
      (es[i].local ??= new THREE.Matrix4()).multiplyMatrices(inv, es[i].obj.matrixWorld);
    }
    // Levels are picked in the root's frame: the camera is brought into it.
    camL.copy(camera.position).applyMatrix4(inv);
    const { hi: ih, lo: il } = idx.current;
    ih.length = il.length = 0;
    let changed = fresh || !!g.moved;
    const animated = g.moved;
    g.moved = false;
    for (let i = 0; i < es.length && i < n; i++) {
      const w = es[i].local ?? es[i].obj.matrixWorld;
      wp.setFromMatrixPosition(w);
      const e = w.elements;
      const sc = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
      const rel = wp.distanceTo(camL) / Math.max(1e-6, radius * sc);
      // 15 % hysteresis around each threshold, so a piece near one does not pop back and forth.
      const en = es[i];
      const h = 0.15;
      const cull = en.level === 0 ? CULL * (1 - h) : CULL * (1 + h);
      const far = en.level === 2 ? LOD_FAR * (1 - h) : LOD_FAR * (1 + h);
      if (en.hidden || rel > cull) {
        if (en.level !== 0) changed = true;
        en.level = 0;
        continue;
      }
      const level = lo && rel > far ? 2 : 1;
      if (level !== en.level) changed = true;
      en.level = level;
      if (en.level === 2 && lo) {
        if (changed) lo.setMatrixAt(il.length, w);
        il.push(i);
      } else {
        if (changed) hi.setMatrixAt(ih.length, w);
        ih.push(i);
      }
    }
    if (changed && (!animated || fresh)) gl.shadowMap.needsUpdate = true;
    if (changed) for (const [m, list] of [[hi, ih], [lo, il]] as const) {
      if (!m) continue;
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }

    L.stamp = store.stamp;
    L.cam.copy(camera.position);
  });
  const handlers = (which: "hi" | "lo") => ({
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      const i = e.instanceId !== undefined ? idx.current[which][e.instanceId] : undefined;
      const h = i !== undefined ? g.entries[i]?.hov : null;
      if (!h || !enter) return;
      e.stopPropagation();
      enter(h.k, typeof h.extra === "function" ? h.extra() : h.extra, e, h.scope);
    },
    onPointerOut: leave,
  });
  return (
    <>
      <primitive object={hi} {...handlers("hi")} />
      {lo ? <primitive object={lo} {...handlers("lo")} /> : null}
    </>
  );
}

/**
 * Holds the hardware tree. Its world matrices are recomputed only when something inside was
 * re-rendered (the store's stamp moved), not on every frame: tens of thousands of static groups.
 */
class Frozen extends THREE.Group {
  store: Store | null = null;
  private seen = -1;
  // The parent passes force=true every frame (its own matrix is re-composed each frame), so it is
  // ignored: anything that really moves this tree re-renders it, which moves the stamp.
  private parentSeen = new THREE.Matrix4();
  override updateMatrixWorld() {
    // The whole tree did move when its parent did (the Orbit page flies the hardware around the Earth).
    const moved = !!this.parent && !this.parentSeen.equals(this.parent.matrixWorld);
    if (!moved && this.store && this.seen === this.store.stamp) return;
    if (this.store) this.seen = this.store.stamp;
    if (this.parent) this.parentSeen.copy(this.parent.matrixWorld);
    super.updateMatrixWorld(true);
  }
}

/**
 * Draws every Box, Cyl, Rod and Blender piece inside as instanced meshes, one per
 * (geometry, material). `enter`/`leave` are the hover handlers of the view.
 */
export function Batch({ children, enter, leave }: { children: ReactNode; enter: Enter | null; leave: () => void }) {
  const store = useMemo(() => new Store(), []);
  const root = useRef<THREE.Group>(null);
  const content = useMemo(() => {
    const f = new Frozen();
    f.store = store;
    return f;
  }, [store]);
  const [, setV] = useState(0);
  useEffect(() => {
    store.onStructure = () => setV(store.structure);
    return () => {
      store.onStructure = null;
    };
  }, [store]);
  return (
    <group ref={root}>
      <primitive object={content}>
        <BatchContext.Provider value={store}>{children}</BatchContext.Provider>
      </primitive>
      {[...store.groups.values()].map((g) => (
        <BatchMesh key={`${g.key}|${g.entries.length}`} g={g} root={root} store={store} enter={enter} leave={leave} />
      ))}
    </group>
  );
}

export const useBatch = () => useContext(BatchContext);
