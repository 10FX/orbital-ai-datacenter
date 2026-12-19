import { captureStep } from "./studioMotion";
import { createRoot, extend } from "@react-three/fiber";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import * as T from "three";
import { catalog, presets } from "./engine/catalog";
import { evaluateSatellite } from "./engine/satellite";
import { evaluateAssembly, DOCKED_RADIUS, WING_MAST, type ModuleKind } from "./assembly/model";
import { BASE } from "./assembly/presets";
import { buildStation, DEFAULT_RECIPE } from "./assembly/recipe";
import { BerthingPort, WingMount } from "./assembly/Mounts";
import { Truss, Ring, Bulkhead, Shell, Lines, ModuleModel, TrussBody, ComputeInside } from "./assembly/Station3D";
import { SatelliteHardware, type SatelliteSection } from "./components/hardware/Satellite";
import { Avionics, Copv, Gyro, HallThruster, PowerBox, Rack, RadiatorWing, SolarWing } from "./components/hardware/parts";
import { COPV, RAD_SEGMENT } from "./components/hardware/dims";
import { Kit, KitProvider, type MatDef } from "./components/hardware/kit";
import { prepareModels } from "./components/hardware/models";

type Field = [label: string, initial: number, min: number, max: number, step: number];
type Item = { family: string; label: string; fields: Field[]; render: (...values: number[]) => ReactNode };
export const library = new Map<string, Item>();
function add(family: string, id: string, label: string, render: Item["render"], ...fields: Field[]) {
  library.set(id, { family, label, render, fields });
}

const energy = "Énergie et refroidissement";
const width: Field = ["Largeur (m)", 4, 0.8, 15, 0.1];
const length: Field = ["Longueur (m)", 12, 1, 120, 0.1];
add(energy, "solar", "Panneau solaire déployable", (l,w) => <SolarWing length={l} width={w} extra="" />, length, width);
add(energy, "radiator", "Aile de radiateurs", (l,w) => <RadiatorWing length={l} width={w} extra="" />, length, width);
add(energy, "panel", "Panneau radiateur simple", w => <RadiatorWing length={RAD_SEGMENT} width={w} extra="" />, width);
add(energy, "pmad", "Distribution électrique PMAD", d => <PowerBox size={[0.6,0.5,d]} extra="" />, ["Profondeur (m)",0.45,0.1,1,0.05]);

const structure = "Poutres et structure";
for (const t of catalog.assembly.trusses) {
  const aluminium = t.id === "iss_its";
  add(structure, t.id, aluminium ? "Poutre ISS · aluminium" : "Poutre treillis · carbone",
    (n, od) => <Truss length={n*t.bay_m} width={t.width_m} bay={t.bay_m} odMm={od} look={aluminium ? "aluminium" : "carbon"} />,
    ["Travées", 4, 1, 50, 1], ["Ø longeron (mm)", t.longeron_od_mm, 20, 400, 5]);
}
add(structure, "mast", "Mât d’aile", l => <WingMount width={3} length={l} solar/>, ["Longueur (m)", WING_MAST, 0.5, 6, 0.1]);
add(structure, "adapter", "Adaptateur d’amarrage", () => <BerthingPort width={3}/>);
const radius: Field = ["Rayon (m)", DOCKED_RADIUS, 0.5, 8, 0.1];
add(structure, "shell", "Coque de module en coupe", (r,l) => <Shell r={r} len={l}/>, radius, length);
add(structure, "ring", "Anneau de renfort", r => <Ring r={r}/>, radius);
add(structure, "bulkhead", "Fond bombé", r => <group scale={[1,0.16,1]}><Bulkhead r={r}/></group>, radius);

const equipment = "Calcul et équipements";
add(equipment, "rack", "Baie NVL72 · tiroir sorti", g => <Rack gpus={g} perRack={72} pull extra=""/>, ["GPU",72,4,72,4]);
add(equipment, "rackbank", "Baies de calcul en couronne", () => <ComputeInside r={DOCKED_RADIUS} len={8} gpus={288} perRack={72}/>);
add(equipment, "avionics", "Avionique", d => <Avionics size={[0.4,d,0.5]} extra=""/>, ["Profondeur (m)",0.5,0.1,1,0.05]);
add(equipment, "tank", "Réservoir d’argon COPV", (l,d) => <Copv l={l} d={d} extra=""/>, ["Longueur (m)",COPV.maxL,0.7,4,0.1],["Ø (m)",COPV.maxD,0.2,0.7,0.05]);
add(equipment, "small", "Petite roue de réaction", () => <Gyro kind="small" extra=""/>);
add(equipment, "firing", "Propulseur en fonctionnement", () => <HallThruster extra=""/>);

const design = presets.find(p => p.id === "ref_100kw")!.satellite;
const satellite = evaluateSatellite(design, catalog);
const sections: Record<SatelliteSection, string> = {
  bus: "Châssis et isolation MLI", compute: "Ensemble des baies", coolant: "Pompe, collecteurs et tuyaux",
  wings: "Ailes solaires et moteurs", harness: "Faisceaux électriques", radiators: "Radiateurs et traverses",
  wall: "Paroi des équipements", propulsion: "Réservoirs et propulsion", links: "Terminaux de communication",
};
for (const [id,label] of Object.entries(sections)) {
  add("Satellite · 100 kW", id, label, () => <SatelliteHardware s={satellite} design={design} section={id as SatelliteSection}/>);
}
add("Satellite · 100 kW", "satellite", "Satellite complet", cut => <SatelliteHardware showEva s={satellite} design={design} cutaway={!!cut}/>,
  ["Vue en coupe",0,0,1,1]);

const station = "Station et modules";
const assembly = buildStation(BASE, {...DEFAULT_RECIPE, count: 1}, catalog);
const result = evaluateAssembly(assembly, catalog);
const beam = catalog.assembly.trusses.find(t => t.id === assembly.truss)!;
const kinds: Record<ModuleKind,string> = {
  compute: "Module de calcul", power: "Module d’énergie", radiator: "Module thermique",
  comms: "Module de communication", core: "Cœur de station", cell: "Cellule autonome et amarrage",
};
const cells = buildStation(BASE, {...DEFAULT_RECIPE, layout:"cells", count:1}, catalog);
for (const [kind,label] of Object.entries(kinds)) {
  const a = kind === "cell" ? cells : assembly;
  const r = kind === "cell" ? evaluateAssembly(cells,catalog) : result;
  const i = a.modules.findIndex(m => m.kind === kind);
  add(station, "module-"+kind, label, () => <ModuleModel a={a} def={a.modules[i]} m={r.modules[i]} width={beam.width_m} yC={0}/>);
}
add(station,"lines","Câbles et conduites de poutre", () => <Lines r={result} comX={result.com.x} width={beam.width_m}/>);
add(station,"station","Station assemblée", (installed,cutaway) =>
  <TrussBody showEva a={assembly} r={result} installed={installed} cutaway={!!cutaway}/>,
  ["Modules installés",result.modules.length,0,result.modules.length,1],["Vue en coupe",0,0,1,1]);

class WorkshopKit extends Kit {
  override get(key: string, look: string, def: MatDef) {
    const m = super.get(key, look, def);
    m.name = key + "|" + look;
    return m;
  }
}

// Mount the production components without a second render loop. The workshop
// frames their meshes after all instance matrices and model refs are populated.
function Capture({ children, done }: { children: ReactNode; done: (g:T.Group) => void }) {
  const ref = useRef<T.Group>(null!);
  useLayoutEffect(() => {
    const source = ref.current;
    source.updateMatrixWorld(true);
    const group = new T.Group();
    source.traverse(o => {
      if (o instanceof T.LOD) o.children.forEach((c,i) => c.visible = i === 0);
    });
    source.traverseVisible(o => {
      if (!(o instanceof T.Mesh) || (o instanceof T.InstancedMesh && !o.count)) return;
      const mesh = o.clone(false);
      o.matrixWorld.decompose(mesh.position,mesh.quaternion,mesh.scale);
      captureStep(o,mesh);
      group.add(mesh);
    });
    done(group);
  }, [done]);
  return <group ref={ref}>{children}</group>;
}

export async function makeBuilder(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
  extend({ Group:T.Group, Mesh:T.Mesh, InstancedMesh:T.InstancedMesh, LOD:T.LOD, BoxGeometry:T.BoxGeometry, SphereGeometry:T.SphereGeometry, CylinderGeometry:T.CylinderGeometry, PlaneGeometry:T.PlaneGeometry, TorusGeometry:T.TorusGeometry, RingGeometry:T.RingGeometry, CircleGeometry:T.CircleGeometry, CapsuleGeometry:T.CapsuleGeometry });
  const root = createRoot(renderer.domElement);
  await root.configure({gl:renderer, camera, frameloop:"never", dpr:renderer.getPixelRatio()});
  // Fiber initializes the canvas with a fixed inline size. Hand sizing back to
  // the flex layout and the studio's ResizeObserver when the toolbar wraps.
  renderer.domElement.style.removeProperty("width");
  renderer.domElement.style.removeProperty("height");
  const kit = new WorkshopKit();
  let key = 0;
  return async (element: ReactNode) => {
    await prepareModels();
    return new Promise<T.Group>(done => {
      root.render(<KitProvider value={kit}><Capture key={++key} done={done}>{element}</Capture></KitProvider>);
    });
  };
}
