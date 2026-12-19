// Display clearances in metres, relative to the satellite's central load frame.
export const SOLAR_ROOT = 0.39;
export const BLANKET_START = SOLAR_ROOT + 0.24 + 0.35;
export const RADIATOR_START = 0.05 + 0.6;
export const centred = (i: number, n: number, pitch: number) => (i - (n - 1) / 2) * pitch;

// Keep the centre clear for the solar drive. Fill a pair of opposed rails
// before adding more outboard. Centre even the last, partly filled rail.
export function engineRails(count: number, hx: number, hy: number) {
  const capacity = Math.max(1, Math.floor((2 * hy - 0.24) / 0.55));
  const perSide = Math.ceil(count / 2);
  return Array.from({ length: count }, (_, i) => {
    const sign = i % 2 ? -1 : 1;
    const j = Math.floor(i / 2);
    const col = Math.floor(j / capacity);
    const n = Math.min(capacity, (sign > 0 ? perSide : Math.floor(count / 2)) - col * capacity);
    return { x: sign * (Math.max(0.61, hx - 0.26) + col * 0.56), y: centred(j % capacity, n, 0.55) };
  });
}

// Terminals occupy two edge rails. Keep the centreline free for the mast
// when a tall array runs past the roof.
export function terminalRails(count: number, width: number, hz: number) {
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? -1 : 1;
    const j = Math.floor(i / 2);
    const x = (j % 2 ? -1 : 1) * (0.32 + width / 2 + Math.floor(j / 2) * (width + 0.14));
    return { side, x, z: side * (hz - 0.35) };
  });
}

export function tankCradle(count: number, length: number, diameter: number, hx: number, hz: number) {
  const per = Math.ceil(count / 2);
  const pitch = length + 0.24;
  const half = Math.max(hx, per * pitch / 2);
  const z = Math.max(diameter / 2 + 0.33, hz * 0.55);
  const seats = Array.from({ length: count }, (_, i) => ({
    x: centred(Math.floor(i / 2), i % 2 ? Math.floor(count / 2) : per, pitch),
    z: i % 2 ? -z : z,
  }));
  return { half, z, seats };
}

// Short-radius pressure vessels cannot accept a full NVL72 radially.
// Two back-to-back rows share a service chase, facing the access panels.
export function axialBay(radius: number, racks: number, width: number, depth: number, height: number) {
  const pitch = width+0.07;
  const halfDepth = depth+0.12;
  const chord = 2*Math.sqrt(Math.max(0,(radius-0.18)**2 - halfDepth**2));
  const across = Math.floor(chord/pitch);
  if (!across) return null;
  const decks = Math.ceil(racks/(2*across));
  const step = height+0.16;
  const slots = Array.from({length:racks}, (_,i) => {
    const deck = Math.floor(i/(2*across));
    const j = i%(2*across);
    const cols = Math.ceil(Math.min(2*across,racks-2*deck*across)/2);
    const side = i%2 ? -1 : 1;
    return { x: centred(Math.floor(j/2),cols,pitch), z: side*(depth/2+0.12), side, deck };
  });
  return { decks, step, slots, length: decks*step+0.18 };
}
