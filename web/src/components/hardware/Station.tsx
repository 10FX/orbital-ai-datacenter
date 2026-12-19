// A station of identical cells, each one the real satellite, docked side by side in the plane
// that faces the sun (Y-Z). Far cells are instanced boxes (bus, wings, radiators); the cells
// nearest the camera are swapped for the full hardware model.
import { useFrame, useThree } from "@react-three/fiber";
import { Install, Playback } from "./AssemblyMotion";
import { travel, type Stage } from "./motion";
import { useContext, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { SatelliteResult } from "../../engine/satellite";
import type { SatelliteDesign } from "../../engine/types";
import { BLANKET_START, RADIATOR_START } from "./mounting";
import { useMat } from "./kit";
import { SatelliteHardware, satLayout } from "./Satellite";

type V3 = [number, number, number];

/** Grid of cells in the Y-Z plane. Pitches leave each cell's wings and radiators clear of its neighbours. */
export function stationGrid(s: SatelliteResult, d: SatelliteDesign, cells: number) {
  const L = satLayout(s, d);
  const g = s.geometry;
  const pitchZ = 2 * (L.hz + BLANKET_START + g.wing_length_m) + 2;
  const pitchY = Math.max(L.stack, 2 * (L.hy + RADIATOR_START + g.rad_length_m)) + 2;
  const cols = Math.max(1, Math.round(Math.sqrt((cells * pitchY) / pitchZ)));
  const rows = Math.ceil(cells / cols);
  const pos: V3[] = [];
  for (let i = 0; i < cells; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    pos.push([0, ((rows - 1) / 2 - r) * pitchY, (c - (cols - 1) / 2) * pitchZ]);
  }
  return { L, pitchY, pitchZ, cols, rows, pos, spanY: rows * pitchY, spanZ: cols * pitchZ };
}

function Instances({ items, geo, k, look, repeat, stages }: { stages?:Stage[]; items: THREE.Matrix4[]; geo: THREE.BufferGeometry; k: string; look: "mli" | "solarCells" | "radiatorPanel" | "aluminium"; repeat?: [number, number] }) {
  const m = useMat(k, look, repeat);
  const timeline=useContext(Playback);
  const instance=useRef<THREE.InstancedMesh|null>(null);
  const last=useRef(1);
  const scratch=useMemo(()=>new THREE.Matrix4(),[]);
  const reduced=useMemo(()=>matchMedia("(prefers-reduced-motion: reduce)").matches,[]);
  useFrame(()=>{
    const mesh=instance.current;
    if(!timeline || !stages?.length || !mesh || last.current===timeline.phase) return;
    last.current=timeline.phase;
    const per=items.length/stages.length;
    let count=0;
    for(let i=0;i<items.length;i++){
      const stage=stages[Math.floor(i/per)];
      if(timeline.phase<stage.start)continue;
      scratch.copy(items[i]);
      if(!reduced)scratch.elements[12]+=stage.offset[0]*travel(timeline.phase,stage.start,stage.end);
      mesh.setMatrixAt(count++,scratch);
    }
    mesh.count=count;
    mesh.instanceMatrix.needsUpdate=true;
    mesh.computeBoundingSphere();
  },-3);
  const ref = (mesh: THREE.InstancedMesh | null) => {
    instance.current=mesh;
    if (!mesh) return;
    last.current=1;
    mesh.count=items.length;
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
    link: new THREE.CylinderGeometry(1,1,1,10),
  }), [hx, hy, hz, g.wing_width_m, g.wing_length_m, g.rad_width_m, g.rad_length_m]);

  // Approach perpendicular to the grid, one diagonal at a time. Full and
  // distant instances share their original cell's phase through LOD swaps.
  const steps=useMemo(()=>G.pos.map((_,i):Stage=>{
    const start=0.66*(i%G.cols+Math.floor(i/G.cols))/Math.max(1,G.cols+G.rows-2);
    return {start,end:start+0.32,offset:[-Math.max(4,G.L.radius*0.52),0,0]};
  }),[G]);
  const mats = useMemo(() => {
    const hide = new Set(detail);
    const bus: THREE.Matrix4[] = [], wing: THREE.Matrix4[] = [], rad: THREE.Matrix4[] = [], link: THREE.Matrix4[] = [];
    const m = (x: number, y: number, z: number, q?: THREE.Quaternion, sc?: THREE.Vector3) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q ?? new THREE.Quaternion(), sc ?? new THREE.Vector3(1, 1, 1));
    const up = new THREE.Quaternion();
    const alongZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
    const alongX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),Math.PI/2);
    // Offset the lattice from both the thermal panels and the solar drives.
    // The short transverse stubs meet the corner of each load frame.
    const tube = (x:number,y:number,z:number,q:THREE.Quaternion,len:number,r:number) =>
      link.push(m(x,y,z,q,new THREE.Vector3(r,len,r)));
    G.pos.forEach(([, y, z], i) => {
      const c = i % G.cols;
      const x = hx+0.38, top = y+hy, rear = z-hz;
      tube(hx+0.19,top,rear,alongX,0.42,0.16);
      tube(x,top,rear,up,0.42,0.23);
      if (c < G.cols-1 && i+1<cells) {
        tube(x,top,rear+G.pitchZ/2,alongZ,G.pitchZ,0.12);
        for (const dz of [0.26,G.pitchZ/2,G.pitchZ-0.26]) tube(x,top,rear+dz,alongZ,0.12,0.21);
      }
      if (i+G.cols<cells) {
        tube(x,top-G.pitchY/2,rear,up,G.pitchY,0.12);
        for (const dy of [0.26,G.pitchY/2,G.pitchY-0.26]) tube(x,top-dy,rear,up,0.12,0.21);
      }
      if (hide.has(i)) return;
      bus.push(m(0, y, z));
      for(const side of [-1,1]) {
        tube(0,y,z+side*(hz+0.12),up,Math.max(hy*2,wingY(pairs-1)*2),0.11);
        tube(0,y+side*hy,z,alongX,Math.max(hx*2,radX(pairs-1)*2),0.11);
      }
      for (let k = 0; k < wings; k++) {
        const side = k % 2 === 0 ? 1 : -1;
        tube(0,y+wingY(Math.floor(k/2)),z+side*(hz+BLANKET_START/2),alongZ,BLANKET_START,0.16);
        tube(radX(Math.floor(k/2)),y+side*(hy+RADIATOR_START/2),z,up,RADIATOR_START,0.16);
        wing.push(m(0, y + wingY(Math.floor(k / 2)), z + side * (hz + BLANKET_START + g.wing_length_m / 2)));
        rad.push(m(radX(Math.floor(k / 2)), y + side * (hy + RADIATOR_START + g.rad_length_m / 2), z));
      }
    });
    return {bus,wing,rad,link,stages:steps.filter((_,i)=>!hide.has(i))};
  }, [G, steps, detail, cells, wings, hx, hy, hz, g.wing_length_m, g.rad_length_m]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <group ref={root}>
      <Instances stages={mats.stages} items={mats.bus} geo={geos.bus} k="structure" look="mli" repeat={[hz * 2, hy * 2]} />
      <Instances stages={mats.stages} items={mats.wing} geo={geos.wing} k="solar" look="solarCells" repeat={[g.wing_length_m, g.wing_width_m]} />
      <Instances stages={mats.stages} items={mats.rad} geo={geos.rad} k="radiators" look="radiatorPanel" repeat={[g.rad_width_m, g.rad_length_m]} />
      <Instances items={mats.link} geo={geos.link} k="structure" look="aluminium" />
      {detail.map((i) => (
        <Install key={i} {...steps[i]}>
          <group position={G.pos[i]}><SatelliteHardware s={s} design={design}/></group>
        </Install>
      ))}
    </group>
  );
}
