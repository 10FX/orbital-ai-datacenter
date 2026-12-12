// Procedural textures for the satellite model, drawn once on a canvas (no downloads).
// Each texture covers 1 m x 1 m; parts set `repeat` to their size in metres so the
// cells, tubes and blankets keep their real dimensions whatever the part's size.
import * as THREE from "three";

const cache = new Map<string, THREE.CanvasTexture>();

function make(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Solar blanket: 8 x 8 cells of 12.5 cm, dark blue with silver busbars and a thin gap. */
export const solarTexture = () =>
  make("solar", 512, (g, s) => {
    // Gaps between cells: the blanket's grey-silver interconnects, not bright white.
    g.fillStyle = "#6f7784";
    g.fillRect(0, 0, s, s);
    const n = 8;
    const p = s / n;
    const r = rand(7);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = i * p + 2, y = j * p + 2, w = p - 4;
        const grd = g.createLinearGradient(x, y, x + w, y + w);
        const k = 0.9 + r() * 0.2;
        grd.addColorStop(0, `rgb(${18 * k},${32 * k},${78 * k})`);
        grd.addColorStop(1, `rgb(${10 * k},${20 * k},${55 * k})`);
        g.fillStyle = grd;
        g.fillRect(x, y, w, w);
        g.fillStyle = "rgba(190,200,220,0.4)";
        for (let b = 1; b < 4; b++) g.fillRect(x + (b * w) / 4 - 0.5, y, 1, w);
        g.fillStyle = "rgba(190,200,220,0.16)";
        for (let b = 1; b < 12; b++) g.fillRect(x, y + (b * w) / 12, w, 0.5);
      }
  });

/** Roughness for the solar blanket: glassy cells, matte gaps. */
export const solarRoughness = () =>
  make("solar-r", 128, (g, s) => {
    g.fillStyle = "#c0c0c0";
    g.fillRect(0, 0, s, s);
    const p = s / 8;
    g.fillStyle = "#383838";
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) g.fillRect(i * p + 1, j * p + 1, p - 2, p - 2);
  }, false);

/** Deployable radiator: white panel with coolant tubes every 25 cm and a manifold. */
export const radiatorTexture = () =>
  make("radiator", 256, (g, s) => {
    g.fillStyle = "#e9edf2";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) {
      const x = (i + 0.5) * (s / 4);
      g.fillStyle = "#b9c2cf";
      g.fillRect(x - 3, 0, 6, s);
      g.fillStyle = "#ffffff";
      g.fillRect(x - 1, 0, 1.5, s);
    }
    g.strokeStyle = "rgba(120,130,150,0.35)";
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, s - 1, s - 1);
  });

/** Gold multi-layer insulation, wrinkled. */
export const mliTexture = () =>
  make("mli", 512, (g, s) => {
    g.fillStyle = "#b8862b";
    g.fillRect(0, 0, s, s);
    const r = rand(3);
    for (let k = 0; k < 900; k++) {
      const x = r() * s, y = r() * s, w = 8 + r() * 70, h = 2 + r() * 12;
      const light = r() > 0.5;
      g.fillStyle = light ? `rgba(255,226,140,${0.08 + r() * 0.2})` : `rgba(90,55,10,${0.08 + r() * 0.2})`;
      g.save();
      g.translate(x, y);
      g.rotate((r() - 0.5) * 1.2);
      g.fillRect(-w / 2, -h / 2, w, h);
      g.restore();
    }
    g.strokeStyle = "rgba(60,40,10,0.5)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, s - 2, s - 2);
  });

/** Server rack front: blades with status LEDs (also used as the emissive map). */
export const rackTexture = (emissive = false) =>
  make(emissive ? "rack-e" : "rack", 256, (g, s) => {
    g.fillStyle = emissive ? "#000" : "#24272e";
    g.fillRect(0, 0, s, s);
    const r = rand(11);
    const rows = 16;
    for (let j = 0; j < rows; j++) {
      const y = (j * s) / rows;
      if (!emissive) {
        g.fillStyle = j % 2 ? "#30343d" : "#2a2e36";
        g.fillRect(6, y + 1, s - 12, s / rows - 2);
        g.fillStyle = "#1a1c21";
        for (let v = 0; v < 18; v++) g.fillRect(40 + v * 11, y + 4, 6, s / rows - 8);
      }
      for (let l = 0; l < 3; l++) {
        const on = r() > 0.25;
        g.fillStyle = on ? (l === 0 ? "#6f5bff" : r() > 0.5 ? "#39c6ff" : "#3ecf8e") : emissive ? "#000" : "#111";
        g.fillRect(12 + l * 8, y + s / rows / 2 - 2, 4, 4);
      }
    }
  });

/**
 * Front bezel of one 1U tray (53.7 cm x 4.4 cm), drawn on a 12:1 canvas.
 * kind: compute (vents, NIC cages, LEDs), switch (port cages), power (PSU slots with fans).
 */
export const trayTexture = (kind: "compute" | "switch" | "power", emissive = false) =>
  make(`tray-${kind}-${emissive ? "e" : "c"}`, 768, (g, s) => {
    const h = s / 12;
    g.fillStyle = emissive ? "#000" : "#2b2f37";
    g.fillRect(0, 0, s, s);
    const r = rand(kind === "compute" ? 5 : kind === "switch" ? 9 : 13);
    for (let row = 0; row < 12; row++) {
      const y = row * h;
      if (!emissive) {
        g.fillStyle = "#353a44";
        g.fillRect(2, y + 2, s - 4, h - 4);
        // handles
        g.fillStyle = "#9aa1ad";
        g.fillRect(6, y + 10, 10, h - 20);
        g.fillRect(s - 16, y + 10, 10, h - 20);
        if (kind === "compute") {
          g.fillStyle = "#14161a";
          for (let v = 0; v < 40; v++) for (let w = 0; w < 4; w++) g.fillRect(30 + v * 9, y + 12 + w * 9, 5, 5);
          g.fillStyle = "#0e0f12";
          for (let p = 0; p < 4; p++) g.fillRect(420 + p * 72, y + 14, 60, h - 28);
          g.fillStyle = "#6c7380";
          for (let p = 0; p < 4; p++) g.fillRect(424 + p * 72, y + 18, 52, 3);
        } else if (kind === "switch") {
          g.fillStyle = "#0e0f12";
          for (let p = 0; p < 16; p++) g.fillRect(40 + p * 42, y + 14, 34, h - 28);
          g.fillStyle = "#6c7380";
          for (let p = 0; p < 16; p++) g.fillRect(43 + p * 42, y + 17, 28, 2);
        } else {
          for (let p = 0; p < 6; p++) {
            const x = 40 + p * 118;
            g.fillStyle = "#1c1f24";
            g.fillRect(x, y + 8, 106, h - 16);
            g.fillStyle = "#0a0b0d";
            g.beginPath();
            g.arc(x + 30, y + h / 2, h / 2 - 14, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
      for (let l = 0; l < 3; l++) {
        const on = r() > 0.2;
        const col = kind === "power" ? "#3ecf8e" : l === 0 ? "#3ecf8e" : r() > 0.5 ? "#39c6ff" : "#3ecf8e";
        g.fillStyle = on ? col : emissive ? "#000" : "#111";
        g.fillRect(22 + l * 0, y + 12 + l * 12, 5, 5);
      }
    }
  });

/** Value noise in [0, 1] on a tiling grid of `cells` cells (seeded). */
function tileNoise(size: number, cells: number, seed: number) {
  const r = rand(seed);
  const grid = Array.from({ length: cells * cells }, () => r());
  const at = (i: number, j: number) => grid[((j % cells + cells) % cells) * cells + ((i % cells + cells) % cells)];
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells, v = (y / size) * cells;
      const i = Math.floor(u), j = Math.floor(v);
      let fx = u - i, fy = v - j;
      fx = fx * fx * (3 - 2 * fx);
      fy = fy * fy * (3 - 2 * fy);
      const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
      const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
      out[y * size + x] = a + (b - a) * fy;
    }
  return out;
}

function putGrey(g: CanvasRenderingContext2D, s: number, v: (i: number) => number) {
  const img = g.createImageData(s, s);
  for (let i = 0; i < s * s; i++) {
    const c = Math.max(0, Math.min(255, v(i) * 255));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = c;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

/**
 * Brushed-metal roughness: fine streaks along one direction with a few scuffs, around mid grey,
 * so a material's own roughness value still sets the overall sheen (the map multiplies it).
 */
export const brushedRoughness = () =>
  make("brushed", 512, (g, s) => {
    const r = rand(21);
    const row = new Float32Array(s).map(() => r());
    const blot = tileNoise(s, 6, 22);
    putGrey(g, s, (i) => {
      const y = Math.floor(i / s);
      return 0.72 + 0.22 * (row[y] - 0.5) + 0.28 * (blot[i] - 0.5);
    });
  }, false);

/**
 * Crinkle relief of multi-layer insulation: sharp creases (ridged noise at three scales)
 * plus a few broad folds, so the light breaks into the facets real blankets show.
 */
export const mliHeight = () =>
  make("mli-h", 1024, (g, s) => {
    const n1 = tileNoise(s, 8, 31), n2 = tileNoise(s, 23, 32), n3 = tileNoise(s, 61, 33);
    putGrey(g, s, (i) => {
      const ridge = (n: number) => 1 - Math.abs(2 * n - 1);
      return 0.35 * n1[i] + 0.4 * ridge(n2[i]) + 0.25 * ridge(n3[i]);
    });
  }, false);

/** Relief of the solar blanket: cells sit proud of the gaps, busbars and fingers proud of the cells. */
export const solarHeight = () =>
  make("solar-h", 1024, (g, s) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, s, s);
    const p = s / 8;
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        const x = i * p + 4, y = j * p + 4, w = p - 8;
        g.fillStyle = "#808080";
        g.fillRect(x, y, w, w);
        g.fillStyle = "#c8c8c8";
        for (let b = 1; b < 4; b++) g.fillRect(x + (b * w) / 4 - 1, y, 2, w);
        g.fillStyle = "#9a9a9a";
        for (let b = 1; b < 24; b++) g.fillRect(x, y + (b * w) / 24, w, 1);
      }
  }, false);

/** Relief of a radiator panel: raised coolant tubes over a flat face sheet. */
export const radiatorHeight = () =>
  make("radiator-h", 256, (g, s) => {
    g.fillStyle = "#202020";
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 4; i++) {
      const x = (i + 0.5) * (s / 4);
      const grd = g.createLinearGradient(x - 6, 0, x + 6, 0);
      grd.addColorStop(0, "#202020");
      grd.addColorStop(0.5, "#ffffff");
      grd.addColorStop(1, "#202020");
      g.fillStyle = grd;
      g.fillRect(x - 6, 0, 12, s);
    }
  }, false);

/**
 * Thruster plume falloff along the beam (alpha map, v = 0 at the exit, 1 at the far end):
 * dense at the exit, fading out as the ions spread.
 */
export const plumeFalloff = () =>
  make("plume", 64, (g, s) => {
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, "#000");
    grad.addColorStop(0.55, "#333");
    grad.addColorStop(0.85, "#999");
    grad.addColorStop(1, "#fff");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }, false);
