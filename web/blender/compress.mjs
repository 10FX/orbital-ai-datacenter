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
const out = pjoin(here, "..", "public", "models");
mkdirSync(out, { recursive: true });
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const kb = (n) => (n / 1024).toFixed(1).padStart(7);
for (const f of readdirSync(raw).filter((x) => x.endsWith(".glb")).sort()) {
  const doc = await io.read(pjoin(raw, f));
  await doc.transform(flatten(), join(), weld(), reorder({ encoder: MeshoptEncoder }), meshopt({ encoder: MeshoptEncoder, level: "high" }), prune());
  const dst = pjoin(out, f);
  await io.write(dst, doc);
  const mats = doc.getRoot().listMaterials().length;
  console.log(`${f.padEnd(22)} ${kb(statSync(pjoin(raw, f)).size)} KiB -> ${kb(statSync(dst).size)} KiB  ${mats} materials`);
}
