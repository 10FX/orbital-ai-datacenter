// Real dimensions of the hardware drawn in 3D (metres). Where the catalogue has a size it wins
// (laser terminals); the rest comes from public datasheets and photos, rounded.
// Nothing here feeds the twin engines: it decides how the parts look at their true size. The
// station-assembly model (TS only) uses rackBay so that a compute module is long enough for its racks.

/** One rack unit, 1.75 in. */
export const U = 0.04445;

/** Optical mount in the nominal terminal envelope. The moving head is smaller
 * than the installation clearance. All coordinates refer to the fixed base. */
export const OPTICAL = {
  w:0.31, d:0.29, h:0.47, pivot:0.235, aperture:0.125, socketY:0.023, socketZ:0.112,
};

/** NVIDIA Oberon rack (GB200/GB300/Vera Rubin NVL72): 600 x 2236 x 1068 mm, 48U. */
export const RACK = { w: 0.6, h: 2.236, d: 1.068, units: 48 };

/** 1U tray inside the rack: 21-inch OCP width, ~0.95 m deep. */
export const TRAY = { w: 0.537, d: 0.95 };

/** Accelerators per compute tray (NVL72: 4 GPUs + 2 CPUs per 1U tray). */
export const GPUS_PER_TRAY = 4;

/** Cold plate over one GPU package and over one CPU (approx., from tray photos). */
export const GPU_PLATE = { w: 0.12, h: 0.026, d: 0.1 };
export const CPU_PLATE = { w: 0.075, h: 0.02, d: 0.075 };

/**
 * Slots of one rack from bottom to top, as in an NVL72: power shelves, 8 compute trays,
 * 9 NVLink switch trays, 10 compute trays, power shelves. A partly filled rack keeps the
 * same order with fewer trays (and is that much shorter).
 */
export type Slot = "power" | "compute" | "switch" | "gap";
export function rackSlots(gpus: number, perRack: number): Slot[] {
  const compute = Math.max(1, Math.ceil(gpus / GPUS_PER_TRAY));
  const full = Math.max(1, Math.ceil(perRack / GPUS_PER_TRAY));
  const share = compute / full;
  // NVL72: 9 switch trays and 8 power shelves (33 kW each) for 18 compute trays.
  const switches = perRack >= 32 ? Math.max(1, Math.round(9 * share)) : 0;
  const power = Math.max(2, 2 * Math.round(4 * share));
  const lower = Math.floor(compute * (8 / 18));
  const upper = compute - lower;
  const out: Slot[] = [];
  const push = (s: Slot, n: number) => { for (let i = 0; i < n; i++) out.push(s); };
  push("power", power / 2);
  push("gap", 1);
  push("compute", lower);
  push("switch", switches);
  push("compute", upper);
  push("gap", 1);
  push("power", power / 2);
  return out;
}

/** Height of a rack holding `gpus` accelerators (frame top and bottom included). */
export const rackHeight = (gpus: number, perRack: number) =>
  gpus >= perRack && perRack >= 32 ? RACK.h : rackSlots(gpus, perRack).length * U + 0.12;

/** Slot centre lines shared by isolated, cutaway and instanced racks.
 * A full-height cabinet keeps the 1U pitch. Blank panels take up spare units. */
export function rackRows(gpus:number,perRack:number) {
  const H=rackHeight(gpus,perRack);
  const slots=rackSlots(gpus,perRack);
  const pitch=Math.min(U,(H-0.12)/slots.length);
  const pad=(H-pitch*slots.length)/2;
  const last=slots.lastIndexOf("compute");
  return {H,pitch,pad,rows:slots.map((kind,i)=>({kind,y:pad+(i+0.5)*pitch,drawer:i===last}))};
}

/** Hall thruster, BHT-6000 class: ~36 cm across the magnetic circuit (approx.). */
export const HALL = { r: 0.18, l: 0.16, channelIn: 0.075, channelOut: 0.125 };

/** Argon is stored in carbon-overwrapped pressure vessels; cap the size of one. */
export const COPV = { maxD: 0.7, maxL: 1.8 };

/** ISS lithium-ion battery ORU: 41 x 37 x 21 in. (1.04 x 0.94 x 0.53 m). */
export const BATTERY_ORU = { w: 0.94, h: 0.53, d: 1.04 };

/** ISS control moment gyroscope: ~1.2 m wheel assembly on a base (approx.). */
export const CMG = { r: 0.6, base: 1.25 };

/** Ka-band dish for checkpoints to the ground. */
export const DISH = { d: 0.9 };

/** One ISS heat-rejection panel is ~2.9 m along the deploy direction (8 panels, 23.3 m). */
export const RAD_SEGMENT = 23.3 / 8;

/** Unit-box (in metres) for a part the catalogue gives only as a volume, with a fixed face. */
export function boxesFor(volumeL: number, face: [number, number], maxDepth: number) {
  const v = Math.max(0, volumeL) / 1000;
  const faceA = face[0] * face[1];
  const n = Math.max(1, Math.ceil(v / (faceA * maxDepth)));
  return { n, depth: Math.max(0.05, v / (n * faceA)) };
}

/** Argon tanks for a stored volume: one small tank, or n tanks of the largest size. */
export function tankSet(volumeL: number) {
  const v = Math.max(0.001, volumeL / 1000);
  const capsule = (d: number, l: number) => Math.PI * (d / 2) ** 2 * (l - d) + (4 / 3) * Math.PI * (d / 2) ** 3;
  const big = capsule(COPV.maxD, COPV.maxL);
  if (v <= big) {
    // Grow a 2.5:1 capsule until it holds the volume.
    let d = 0.1;
    while (capsule(d, Math.min(COPV.maxL, Math.max(d, d * 2.5))) < v && d < COPV.maxD) d += 0.01;
    return { n: 1, d, l: Math.min(COPV.maxL, Math.max(d, d * 2.5)) };
  }
  return { n: Math.ceil(v / big), d: COPV.maxD, l: COPV.maxL };
}

export interface WallItem { w: number; h: number; d: number }
export interface Placed { u: number; v: number; out: number }

/**
 * Packs boxes on a wall of width W (u) and height H (v), bottom-up, left to right, then in a
 * new layer further out once the wall is full. Returns the centre of each box on the wall
 * (u, v from the wall centre) and how far its centre stands off the wall.
 */
export function packWall(items: WallItem[], W: number, H: number, gap = 0.1): Placed[] {
  const out: Placed[] = [];
  let layer = 0, layerDepth = 0;
  let u = 0, v = 0, rowH = 0;
  for (const it of items) {
    if (u + it.w > W && u > 0) { u = 0; v += rowH + gap; rowH = 0; }
    if (v + it.h > H && v > 0) { layer += layerDepth + gap; layerDepth = 0; u = 0; v = 0; rowH = 0; }
    out.push({ u: -W / 2 + u + it.w / 2, v: -H / 2 + v + it.h / 2, out: layer + it.d / 2 });
    u += it.w + gap;
    rowH = Math.max(rowH, it.h);
    layerDepth = Math.max(layerDepth, it.d);
  }
  return out;
}

/**
 * NVL72 racks lying radially in a module shell of radius r (depth along the module axis, height
 * towards the shell, two layers back to back), slice after slice: how many fit across a slice and
 * the shell length that `racks` racks need.
 */
export function rackBay(r: number, racks: number, rackH: number) {
  const zMax = Math.min(r - 0.3, rackH + 0.15);
  const chord = 2 * Math.sqrt(Math.max(0, (r - 0.3) ** 2 - zMax ** 2));
  const across = Math.max(1, Math.floor(chord / (RACK.w + 0.05)));
  const perSlice = 2 * across;
  const slices = Math.max(1, Math.ceil(racks / perSlice));
  return { chord, across, perSlice, slices, len: slices * (RACK.d + 0.1) + 0.3 };
}
