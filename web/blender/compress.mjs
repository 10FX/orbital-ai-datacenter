// Compresses the GLB files exported by build_parts.py (blender/raw/) into public/models/:
// flattened, joined per material, welded, quantised and meshopt-compressed.
// No material deduplication: two materials with the same look but different budget lines
// ("compute|copper", "host|copper") must stay apart, the site maps each to its own kit material.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { flatten, join, meshopt, prune, reorder, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join as pjoin } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const raw = pjoin(here, "raw");
const out = process.env.MODEL_STAGE || pjoin(here, "..", "public", "models");
mkdirSync(out, { recursive: true });
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const kb = (n) => (n / 1024).toFixed(1).padStart(7);
const parts = process.argv.slice(2);
const files = parts.length ? parts.flatMap(name => [0, 1].map(lod => `${name}.lod${lod}.glb`)) : readdirSync(raw).filter(x => x.endsWith(".glb")).sort();
for (const f of files) {
  const doc = await io.read(pjoin(raw, f));
  // The app attaches the bezel and PCB maps at runtime. Ordinary GLTF
  // pruning sees no embedded textures and would discard the authored UVs.
  const mapped = f.startsWith("gputray.") || f.startsWith("laser.");
  if(mapped) for(const mesh of doc.getRoot().listMeshes()) for(const p of mesh.listPrimitives()){
    const look=p.getMaterial()?.getName().split("|")[1];
    if(!["trayCompute","pcb","opticalWindow","opticalLabel"].includes(look))p.setAttribute("TEXCOORD_0",null);
  }
  await doc.transform(flatten(), join(), weld(), reorder({ encoder: MeshoptEncoder }), meshopt({ encoder: MeshoptEncoder, level: "high" }), prune({keepAttributes:mapped}));
  const dst = pjoin(out, f);
  await io.write(dst, doc);
  const mats = doc.getRoot().listMaterials().length;
  console.log(`${f.padEnd(22)} ${kb(statSync(pjoin(raw, f)).size)} KiB -> ${kb(statSync(dst).size)} KiB  ${mats} materials`);
}
