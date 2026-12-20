import { studioReferences } from "./studioReferences";
import { previewMotions } from "./studioMotion";
import { duration } from "./components/hardware/motion";
import { islands, extract } from "./studioGeometry";
import { library, makeBuilder } from "./studioParts";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { ALL_PARTS } from "./components/hardware/partNames";
import { Kit, LOOKS } from "./components/hardware/kit";

const part = document.querySelector<HTMLSelectElement>("#part")!;
const lod = document.querySelector<HTMLSelectElement>("#lod")!;
const info = document.querySelector("aside")!;
const canvas = document.querySelector("canvas")!;
const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
const enabled = (id: string) => button(id).ariaPressed === "true";
const labels = {
  hall: "Propulseur Hall", cmg: "Gyroscope CMG", wheel: "Roue de réaction",
  laser: "Terminal laser", battery: "Batterie", sada: "Entraînement solaire",
  pump: "Pompe", dish: "Antenne", gputray: "Plateau GPU", astronaut: "Astronaute",
};
const fields = document.querySelector<HTMLElement>("#fields")!;
const piece = document.querySelector<HTMLSelectElement>("#piece")!;
const instance = document.querySelector<HTMLInputElement>("#instance")!;
const families = new Map<string, HTMLOptGroupElement>();
function option(family: string, label: string, id: string) {
  let group = families.get(family);
  if (!group) {
    group = document.createElement("optgroup");
    group.label = family;
    families.set(family, group);
    part.add(group);
  }
  group.append(new Option(label, id));
}
for (const [id,item] of library) option(item.family, item.label, id);
for (const name of ALL_PARTS) option("Modèles Blender", labels[name] + " · " + name, name);
const requested = new URLSearchParams(location.search).get("part");
part.value = requested && [...part.options].some(o => o.value === requested) ? requested : "solar";

const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = T.ACESFilmicToneMapping;
const scene = new T.Scene();
const pmrem = new T.PMREMGenerator(renderer);
const room = new RoomEnvironment();
scene.environment = pmrem.fromScene(room).texture;
room.dispose();
pmrem.dispose();
scene.environmentIntensity = 0.62;
const key = new T.DirectionalLight(0xfff6e8, 3.1);
key.shadow.mapSize.set(2048,2048);
key.shadow.bias = -0.00016;
scene.add(new T.HemisphereLight(0xb1cbff,0x6286cc,0.36));
key.position.set(3, 5, 2);
scene.add(key);
const camera = new T.PerspectiveCamera(36, 1, 0.001, 100);
const builder = makeBuilder(renderer, camera);
const controls = new OrbitControls(camera, canvas);
let dirty = true;
controls.addEventListener("change", () => { dirty = true; });
function relight() {
  const d = Math.max(0.01,radius);
  key.position.set(1,0.62,0.48).normalize().multiplyScalar(3*d);
  const c = key.shadow.camera;
  c.near = d;
  c.far = 5*d;
  c.left = c.bottom = -d;
  c.top = c.right = d;
  c.updateProjectionMatrix();
  key.shadow.normalBias = d*0.0008;
  key.castShadow = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  dirty = true;
}
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const kit = new Kit();
let model: T.Group | undefined;
let radius = 1;
let request = 0;
const play=button("animate"), cursor=document.querySelector<HTMLInputElement>("#timeline")!;
let tracks:ReturnType<typeof previewMotions>=[];
let playing=false, phase=1, lastTick=0;
function playState(value:boolean){
  playing=value;
  play.ariaPressed=String(playing);
  play.textContent=value?"Ⅱ Pause":part.value==="laser"?"▶ Pointage":part.value==="rack"?"▶ Tiroir":"▶ Montage";
}
function seek(p:number){
  phase=p;
  cursor.value=String(Math.round(p*1000));
  for(const sample of tracks)sample(p);
  dirty=true;
  renderer.shadowMap.needsUpdate=true;
}
cursor.oninput=()=>{playState(false);seek(cursor.valueAsNumber/1000);};
play.onclick=()=>{
  if(phase===1)seek(0);
  lastTick=performance.now();
  playState(!playing);
};

function frame() {
  const half = T.MathUtils.degToRad(camera.fov / 2);
  const angle = Math.min(half, Math.atan(Math.tan(half) * camera.aspect));
  camera.near = radius / 1000;
  camera.far = radius * 200;
  camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  const wide = ["solar","wings","satellite"].includes(part.value);
  // Orient the camera towards the working face of each instrument.
  const views:Record<string,T.Vector3Tuple>={
    station:[1,.38,.56], laser:[1,.49,1.38], dish:[.78,-1.34,.73],
    wheel:[1,1.6,1], small:[1,1.6,1], hall:[.62,1.54,.92],
    panel:[.27,.28,1], radiator:[.48,.63,1], adapter:[1,.52,.52],
  };
  const fallback: T.Vector3Tuple = wide ? [1,.28,.5] : [1,.76,1.4];
  const direction = new T.Vector3(...(views[part.value] ?? fallback));
  dirty = true;
  camera.position.copy(direction).setLength(radius * (wide && camera.aspect>1.55 && piece.value==="-1" ? 0.8 : 1.03) / Math.sin(angle));
  controls.update();
}
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  frame();
}).observe(canvas);
function wireframe() {
  dirty = true;
  model?.traverse(o => {
    if (o instanceof T.Mesh) for (const m of materials(o)) if ("wireframe" in m) m.wireframe = enabled("wire");
  });
}
function materials(o:T.Mesh): T.Material[] {
  return Array.isArray(o.material) ? o.material : [o.material];
}
function release(group: T.Group) {
  group.traverse(o => {
    if (o instanceof T.InstancedMesh) o.dispose();
    if (!(o instanceof T.Mesh) || group.userData.procedural) return;
    o.geometry.dispose();
    if (o.material.name.startsWith("_|")) o.material.dispose();
  });
}
let meshes: T.Mesh[] = [];
let isolated: T.Mesh | undefined;
let caption = "";
const island = document.querySelector<HTMLSelectElement>("#island")!;
let split: number[][] = [];
let previous: T.Mesh | undefined;
let fragment: T.Mesh | undefined;
function clearFragment() {
  fragment?.removeFromParent();
  fragment?.geometry.dispose();
  fragment = undefined;
}
function inspect(reset = true) {
  if (!model) return;
  playState(false);
  seek(1);
  play.hidden=cursor.hidden=piece.value!=="-1" || !tracks.length;
  clearFragment();
  if (isolated) model.remove(isolated);
  isolated = undefined;
  model.position.set(0,0,0);
  const selected = meshes[Number(piece.value)];
  for (const mesh of meshes) mesh.visible = !selected || mesh === selected;
  instance.parentElement!.hidden = !(selected instanceof T.InstancedMesh);
  if (selected instanceof T.InstancedMesh) {
    instance.max = String(selected.count);
    const i = Math.min(selected.count, Math.max(0, Math.floor(instance.valueAsNumber || 0)));
    instance.value = String(i);
    if (i) {
      selected.visible = false;
      const matrix = new T.Matrix4();
      selected.getMatrixAt(i-1, matrix);
      model.updateMatrixWorld(true);
      isolated = new T.Mesh(selected.geometry, selected.material);
      isolated.applyMatrix4(matrix.premultiply(selected.matrixWorld));
      model.add(isolated);
    }
  }
  if (previous !== selected) {
    previous = selected;
    split = selected ? islands(selected.geometry) : [];
    island.replaceChildren(new Option("Tous les éléments ("+split.length+")","-1"));
    split.forEach((triangles,i) => island.add(new Option("Élément "+(i+1)+" · "+triangles.length+" triangles",String(i))));
  }
  island.hidden = split.length < 2 || (selected instanceof T.InstancedMesh && !isolated);
  if (!island.hidden && split[Number(island.value)]) {
    const source = isolated ?? selected;
    source.visible = false;
    model.updateMatrixWorld(true);
    fragment = extract(source, split[Number(island.value)]);
    model.add(fragment);
  }
  const box = new T.Box3();
  const names = new Set<string>();
  let triangles = 0;
  model.updateMatrixWorld(true);
  model.traverseVisible(o => {
    if (!(o instanceof T.Mesh)) return;
    box.expandByObject(o, true);
    o.castShadow = o.receiveShadow = materials(o).every(m => !m.transparent);
    for (const m of materials(o)) names.add(m.uuid);
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 *
      (o instanceof T.InstancedMesh ? o.count : 1);
  });
  const size = box.getSize(new T.Vector3());
  radius = size.length() / 2;
  model.position.sub(box.getCenter(new T.Vector3()));
  wireframe();
  relight();
  if (reset) frame();
  const dims = size.toArray().map(n => (n * 1000).toFixed(1)).join(" × ");
  info.textContent = [caption, dims+" mm", triangles.toLocaleString("fr-FR")+" triangles · "+names.size+(names.size === 1 ? " matériau" : " matériaux")].join("\n");
}
island.onchange = () => inspect();
piece.onchange = () => { instance.value = "0"; inspect(); };
instance.onchange = () => inspect();
canvas.ondblclick = e => {
  if (!model) return;
  const ray = new T.Raycaster();
  ray.setFromCamera(new T.Vector2(2*e.offsetX/canvas.clientWidth-1, 1-2*e.offsetY/canvas.clientHeight), camera);
  const hit = ray.intersectObjects(meshes.filter(m=>m.visible), false)[0];
  piece.value = String(hit ? meshes.indexOf(hit.object as T.Mesh) : -1);
  instance.value = String((hit?.instanceId ?? -1)+1);
  inspect();
};
window.addEventListener("keydown", e => {
  if (e.key === "Escape") { piece.value = "-1"; inspect(); }
});

async function load(reset = false) {
  const id = ++request;
  playState(false);
  tracks=[];
  play.hidden=cursor.hidden=true;
  const item = library.get(part.value);
  const file = `${part.value}.lod${lod.value}.glb`;
  const draft = enabled("draft");
  dirty = true;
  info.textContent = "Chargement…";
  clearFragment();
  island.hidden = true;
  piece.replaceChildren();
  meshes = [];
  instance.parentElement!.hidden = true;
  if (model) {
    scene.remove(model);
    release(model);
    model = undefined;
  }
  try {
    let group: T.Group;
    if (item) {
      const values = Array.from(fields.querySelectorAll("input"), input => input.type==="checkbox" ? Number(input.checked) : input.valueAsNumber);
      const build = await builder;
      if (id !== request) return;
      group = await build(item.render(...values));
      group.userData.procedural = true;
      if (id !== request) return release(group);
      caption = item.label + " · paramétrique";
    } else {
      const res = await fetch(`/${draft ? "blender/stage" : "original"}/${file}`, { cache: "no-store" });
      if (!res.ok || res.headers.get("content-type")?.includes("text/html")) throw Error("Fichier absent");
      const bytes = await res.arrayBuffer();
      group = (await loader.parseAsync(bytes, "")).scene;
      if (id !== request) return release(group);
      group.traverse(o => {
        if (!(o instanceof T.Mesh)) return;
        const name = o.material.name;
        const [line, look, drive] = name.split("|");
        if(drive) o.userData.drive=drive;
        if (line !== "_") {
          o.material.dispose();
          o.material = kit.get(line, look, LOOKS[look as keyof typeof LOOKS]);
          o.material.name = line+"|"+look;
        }
      });
      caption = [draft ? "BROUILLON" : "RÉFÉRENCE", file, (bytes.byteLength / 1024).toFixed(1) + " Kio"].join(" · ");
    }
    if (["cfrp_3m","iss_its"].includes(part.value)) {
      // Expose each structural member, retaining instancing in full assemblies.
      for (const batch of [...group.children]) {
        if (!(batch instanceof T.InstancedMesh)) continue;
        const nodes = batch.geometry.type === "BoxGeometry";
        for (let i=0;i<batch.count;i++) {
          const matrix = new T.Matrix4();
          batch.getMatrixAt(i,matrix);
          const member = new T.Mesh(batch.geometry,batch.material);
          member.applyMatrix4(matrix);
          const diagonal = Math.abs(matrix.elements[5]) > 0.001;
          member.name = batch.name || (nodes ? "Nœud" : i<4 ? "Longeron" : diagonal ? "Diagonale" : "Traverse");
          group.add(member);
        }
        group.remove(batch);
        batch.dispose();
      }
    }
    group.traverse(o => { if (o instanceof T.Mesh) meshes.push(o); });
    if (!meshes.length) throw Error("Aucun maillage");
    model = group;
    scene.add(group);
    piece.add(new Option("Ensemble · "+meshes.length+" maillages", "-1"));
    meshes.forEach((mesh, i) => {
      const count = mesh instanceof T.InstancedMesh ? " × "+mesh.count : "";
      const names: Record<string,string> = {
        solarCells:"Cellules photovoltaïques",solarBack:"Dos en Kapton",carbon:"Mât composite",solarBusbar:"Ruban conducteur",
        steel:"Cordon de tension",mliSilver:"Tambour de déploiement",harness:"Faisceau électrique",
        aluminium: i >= meshes.length-4 ? (i === meshes.length-4 ? "Barre de bout" : "Support") : "Boîtier de déploiement",
      };
      if (part.value === "solar") {
        const attachment = ["Palier","Axe","Bride","Virole","Borne"];
        const pivot = ["Couronne de palier","Axe du tambour","Butée","Jambe de force","Embout de barre"];
        const fittings = ["Moyeu",...attachment,...attachment,"Bride de tête","Ruban de pied",...pivot,...pivot];
        const offset = materials(meshes[2])[0].name.endsWith("|blanketTape") ? 3 : 2;
        mesh.name = i===2 && offset===3 ? "Bandes de renfort" : fittings[i-offset] ?? names[materials(mesh)[0].name.split("|")[1]] ?? "";
      }
      const label = (item && mesh.name) || materials(mesh).map(m => m.name).join(" + ");
      piece.add(new Option((i+1)+" · "+label+count, String(i)));
    });
    tracks=previewMotions(meshes,part.value);
    instance.value = "0";
    inspect(reset);
  } catch (err) {
    if (id === request) info.textContent = part.value+" — "+err;
  }
}
function selectPart() {
  const ref = studioReferences.get(part.value);
  const link = document.querySelector<HTMLAnchorElement>("#reference")!;
  link.hidden = !ref;
  if (ref) {
    link.href = ref.url;
    link.textContent = ref.label + " ↗";
    link.title = ref.note;
  } else {
    link.removeAttribute("href");
    link.textContent = link.title = "";
  }
  const url = new URL(location.href);
  url.searchParams.set("part",part.value);
  history.replaceState(null,"",url);
  const item = library.get(part.value);
  lod.hidden = button("draft").hidden = !!item;
  fields.replaceChildren();
  for (const [text,initial,min,max,step] of item?.fields ?? []) {
    const label = document.createElement("label");
    label.textContent = text;
    const input = document.createElement("input");
    Object.assign(input,{type:"number",min,max,step,value:initial,required:true});
    if (text==="Vue en coupe") {
      input.type="checkbox";
      input.required=false;
      input.checked=!!initial;
      input.style.width="auto";
    }
    input.onchange = () => {
      if (!input.reportValidity()) { input.value = String(initial); }
      void load(true);
    };
    label.append(input);
    fields.append(label);
  }
  void load(true);
}
part.onchange = selectPart;
lod.onchange = () => load();
for (const id of ["wire", "spin", "draft"]) {
  button(id).onclick = () => {
    button(id).ariaPressed = String(!enabled(id));
    if (id === "draft") void load();
    if (id === "wire") wireframe();
    controls.autoRotate = enabled("spin");
  };
}
button("reset").onclick = frame;
button("save").onclick = () => {
  if (!model) return;
  renderer.render(scene, camera);
  const a = document.createElement("a");
  a.download = `${part.value}-lod${lod.value}-${enabled("draft") ? "draft" : "ref"}.png`;
  a.href = canvas.toDataURL();
  a.click();
};
renderer.setAnimationLoop(() => {
  if(playing){
    const now=performance.now();
    const length=part.value==="rack"?2.3:duration;
    seek(Math.min(1,phase+Math.min(0.15,(now-lastTick)*0.001)/length));
    lastTick=now;
    if(phase===1)playState(false);
  }
  controls.update();
  if (!dirty) return;
  dirty = false;
  renderer.render(scene, camera);
});
button("export").onclick = async () => {
  if (!model) return;
  playState(false);
  const a = document.createElement("a");
  const data = await new GLTFExporter().parseAsync(model, {binary:true, onlyVisible:true, maxTextureSize:1024});
  a.href = URL.createObjectURL(new Blob([data as ArrayBuffer], {type:"model/gltf-binary"}));
  a.download = part.value+"-"+(piece.selectedIndex || "ensemble")+".glb";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
selectPart();
