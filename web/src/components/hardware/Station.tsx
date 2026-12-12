// A station of identical cells, each one the real satellite, docked side by side in the plane
// that faces the sun (Y-Z). Far cells are instanced boxes (bus, wings, radiators); the cells
// nearest the camera are swapped for the full hardware model.
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { SatelliteResult } from "../../engine/satellite";
import type { SatelliteDesign } from "../../engine/types";
import { useMat } from "./kit";
import { SatelliteHardware, satLayout } from "./Satellite";

type V3 = [number, number, number];

/** Grid of cells in the Y-Z plane. Pitches leave each cell's wings and radiators clear of its neighbours. */
export function stationGrid(s: SatelliteResult, d: SatelliteDesign, cells: number) {
  const L = satLayout(s, d);
  const g = s.geometry;
  const pitchZ = 2 * (L.hz + 0.8 + g.wing_length_m) + 2;
  const pitchY = Math.max(L.stack, 2 * (L.hy + 0.65 + g.rad_length_m)) + 2;
  const cols = Math.max(1, Math.round(Math.sqrt((cells * pitchY) / pitchZ)));
  const rows = Math.ceil(cells / cols);
  const pos: V3[] = [];
  for (let i = 0; i < cells; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    pos.push([0, ((rows - 1) / 2 - r) * pitchY, (c - (cols - 1) / 2) * pitchZ]);
  }
  return { L, pitchY, pitchZ, cols, rows, pos, spanY: rows * pitchY, spanZ: cols * pitchZ };
}

function Instances({ items, geo, k, look, repeat }: { items: THREE.Matrix4[]; geo: THREE.BufferGeometry; k: string; look: "mli" | "solarCells" | "radiatorPanel" | "aluminium"; repeat?: [number, number] }) {
  const m = useMat(k, look, repeat);
  const ref = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    items.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  if (!items.length) return null;
  return <instancedMesh key={items.length} ref={ref} args={[geo, m, items.length]} />;
}

export function StationCells({ s, design, cells, near = 3 }: { s: SatelliteResult; design: SatelliteDesign; cells: number; near?: number }) {
  const G = useMemo(() => stationGrid(s, design, cells), [s, design, cells]);
  const { camera } = useThree();
  const [detail, setDetail] = useState<number[]>([]);
  const tick = useRef(0);
  const root = useRef<THREE.Group>(null);
  const cam = useMemo(() => new THREE.Vector3(), []);
  // Every ~0.4 s: the cells closest to the camera, if it is close enough to tell them apart.
  useFrame((_, dt) => {
    tick.current += dt;
    if (tick.current < 0.4) return;
    tick.current = 0;
    const reach = G.L.radius * 5;
    // Camera in the station's own frame (the Orbit page flies the station around the Earth).
    cam.copy(camera.position);
    if (root.current) root.current.worldToLocal(cam);
    const scored = G.pos
      .map((p, i) => ({ i, d: cam.distanceTo(new THREE.Vector3(...p)) }))
      .filter((x) => x.d < reach)
      .sort((a, b) => a.d - b.d)
      .slice(0, near)
      .map((x) => x.i)
      .sort((a, b) => a - b);
    if (scored.join() !== detail.join()) setDetail(scored);
  });

  const g = s.geometry;
  const { hx, hy, hz } = G.L;
  const wings = g.rad_panels;
  const pairs = Math.ceil(wings / 2);
  const wingY = (idx: number) => (idx - (pairs - 1) / 2) * (g.wing_width_m + 1.2);
  const radX = (idx: number) => (idx - (pairs - 1) / 2) * (g.rad_width_m + 0.6);
  const geos = useMemo(() => ({
    bus: new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2),
    wing: new THREE.BoxGeometry(0.03, g.wing_width_m, g.wing_length_m),
    rad: new THREE.BoxGeometry(g.rad_width_m, g.rad_length_m, 0.05),
    link: new THREE.CylinderGeometry(0.35, 0.35, 1, 10),
  }), [hx, hy, hz, g.wing_width_m, g.wing_length_m, g.rad_width_m, g.rad_length_m]);

  const mats = useMemo(() => {
    const hide = new Set(detail);
    const bus: THREE.Matrix4[] = [], wing: THREE.Matrix4[] = [], rad: THREE.Matrix4[] = [], link: THREE.Matrix4[] = [];
    const m = (x: number, y: number, z: number, q?: THREE.Quaternion, sc?: THREE.Vector3) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q ?? new THREE.Quaternion(), sc ?? new THREE.Vector3(1, 1, 1));
    const up = new THREE.Quaternion();
    G.pos.forEach(([, y, z], i) => {
      // Docking links to the right and lower neighbours (bus to bus), drawn for every cell.
      const c = i % G.cols, r = Math.floor(i / G.cols);
      if (c < G.cols - 1 && i + 1 < cells) link.push(m(-hx * 0.6, y, z + G.pitchZ / 2, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), new THREE.Vector3(1, G.pitchZ - 2 * hz, 1)));
      if (r < G.rows - 1 && i + G.cols < cells) link.push(m(-hx * 0.6, y - G.pitchY / 2, z - hz * 0.7, up, new THREE.Vector3(1, G.pitchY - 2 * hy, 1)));
      if (hide.has(i)) return;
      bus.push(m(0, y, z));
      for (let k = 0; k < wings; k++) {
        const side = k % 2 === 0 ? 1 : -1;
        wing.push(m(0, y + wingY(Math.floor(k / 2)), z + side * (hz + 0.8 + g.wing_length_m / 2)));
        rad.push(m(radX(Math.floor(k / 2)), y + side * (hy + 0.65 + g.rad_length_m / 2), z));
      }
    });
    return { bus, wing, rad, link };
  }, [G, detail, cells, wings, hx, hy, hz, g.wing_length_m, g.rad_length_m]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <group ref={root}>
      <Instances items={mats.bus} geo={geos.bus} k="structure" look="mli" repeat={[hz * 2, hy * 2]} />
      <Instances items={mats.wing} geo={geos.wing} k="solar" look="solarCells" repeat={[g.wing_length_m, g.wing_width_m]} />
      <Instances items={mats.rad} geo={geos.rad} k="radiators" look="radiatorPanel" repeat={[g.rad_width_m, g.rad_length_m]} />
      <Instances items={mats.link} geo={geos.link} k="structure" look="aluminium" />
      {detail.map((i) => (
        <group key={i} position={G.pos[i]}>
          <SatelliteHardware s={s} design={design} />
        </group>
      ))}
    </group>
  );
}
