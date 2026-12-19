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

// ---- Solar blanket -------------------------------------------------------------------------
// One 1 m tile = one blanket panel. Space-grade triple-junction cells (80 x 40 mm, cropped
// corners) laid in strings on a Kapton substrate, silver interconnects bridging each gap,
// a wider Kapton band between panels (where the blanket folds or rolls).
const SOLAR_PX = 1024;
const SOLAR_EDGE = 7; // px of panel border band on each side (~1 cm)
const SOLAR_COLS = 12, SOLAR_ROWS = 24;
function solarCells(s: number, f: (x: number, y: number, w: number, h: number, i: number, j: number) => void) {
  const k = s / SOLAR_PX;
  const e = SOLAR_EDGE * k;
  const pw = (s - 2 * e) / SOLAR_COLS, ph = (s - 2 * e) / SOLAR_ROWS;
  const gap = 1.6 * k;
  for (let i = 0; i < SOLAR_COLS; i++)
    for (let j = 0; j < SOLAR_ROWS; j++) f(e + i * pw + gap / 2, e + j * ph + gap / 2, pw - gap, ph - gap, i, j);
}
function cellPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number) {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w - c, y);
  g.lineTo(x + w, y + c);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x + c, y + h);
  g.lineTo(x, y + h - c);
  g.lineTo(x, y + c);
  g.closePath();
}

/** Solar blanket colour: deep blue-black cells, silver busbars and tabs, amber Kapton between. */
export const solarTexture = () =>
  make("solar", SOLAR_PX, (g, s) => {
    const r = rand(11);
    // Kapton substrate (seen in the gaps and the panel band), with the panel's silver edge trace.
    g.fillStyle = "#4e3f25";
    g.fillRect(0, 0, s, s);
    g.fillStyle = "#6e5a34";
    g.fillRect(2, 2, s - 4, s - 4);
    g.fillStyle = "#4e3f25";
    g.fillRect(SOLAR_EDGE - 2, SOLAR_EDGE - 2, s - 2 * SOLAR_EDGE + 4, s - 2 * SOLAR_EDGE + 4);
    solarCells(s, (x, y, w, h, _i, j) => {
      // Each cell's anti-reflective coating varies a little: some bluer, some closer to black.
      const k = 0.82 + r() * 0.3, hue = r();
      const grd = g.createLinearGradient(x, y, x + w, y + h);
      grd.addColorStop(0, `rgb(${(14 + 10 * hue) * k},${(24 + 6 * (1 - hue)) * k},${66 * k})`);
      grd.addColorStop(1, `rgb(${(8 + 8 * hue) * k},${15 * k},${44 * k})`);
      g.fillStyle = grd;
      cellPath(g, x, y, w, h, 5);
      g.fill();
      // Front grid: fine fingers across the cell, a busbar along each long edge.
      g.fillStyle = "rgba(170,180,200,0.22)";
      for (let b = 1; b < 16; b++) g.fillRect(x + (b * w) / 16 - 0.4, y + 2, 0.8, h - 4);
      g.fillStyle = "rgba(205,210,220,0.85)";
      g.fillRect(x + 4, y + 1.5, w - 8, 2);
      g.fillStyle = "rgba(205,210,220,0.55)";
      g.fillRect(x + 4, y + h - 3.5, w - 8, 2);
      // Interconnect tabs bridging to the next cell of the string.
      if (j < SOLAR_ROWS - 1) {
        g.fillStyle = "#c9ccd2";
        for (const t of [0.22, 0.5, 0.78]) g.fillRect(x + w * t - 3, y + h - 1, 6, 4.5);
      }
    });
    // String bypass bus at each panel end (copper flats).
    g.fillStyle = "#b07a45";
    g.fillRect(SOLAR_EDGE, 4, s - 2 * SOLAR_EDGE, 3);
    g.fillRect(SOLAR_EDGE, s - 7, s - 2 * SOLAR_EDGE, 3);
  });

/** Roughness of the blanket: glassy cover glass, satin metal, matte Kapton. */
export const solarRoughness = () =>
  make("solar-r", 512, (g, s) => {
    g.fillStyle = "#b8b8b8";
    g.fillRect(0, 0, s, s);
    solarCells(s, (x, y, w, h) => {
      g.fillStyle = "#626262";
      cellPath(g, x, y, w, h, 2.5);
      g.fill();
    });
  }, false);

/** Relief: cells and their cover glass stand proud of the Kapton, busbars and tabs proud of the cells. */
export const solarHeight = () =>
  make("solar-h", SOLAR_PX, (g, s) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, s, s);
    solarCells(s, (x, y, w, h, _i, j) => {
      g.fillStyle = "#7a7a7a";
      cellPath(g, x, y, w, h, 5);
      g.fill();
      g.fillStyle = "#c4c4c4";
      g.fillRect(x + 4, y + 1.5, w - 8, 2);
      g.fillRect(x + 4, y + h - 3.5, w - 8, 2);
      if (j < SOLAR_ROWS - 1) {
        g.fillStyle = "#a0a0a0";
        for (const t of [0.22, 0.5, 0.78]) g.fillRect(x + w * t - 3, y + h - 1, 6, 4.5);
      }
    });
  }, false);

/** Back of the blanket: bare amber Kapton, slightly crinkled, with the white harness traces. */
export const solarBackTexture = () =>
  make("solar-back", 512, (g, s) => {
    g.fillStyle = "#a87a36";
    g.fillRect(0, 0, s, s);
    const r = rand(5);
    for (let k = 0; k < 500; k++) {
      const x = r() * s, y = r() * s, w = 20 + r() * 90, h = 1 + r() * 4;
      g.fillStyle = r() > 0.5 ? "rgba(255,220,150,0.10)" : "rgba(60,35,10,0.12)";
      g.fillRect(x, y, w, h);
    }
    // Harness traces running along the blanket and the panel band.
    g.fillStyle = "rgba(235,232,222,0.75)";
    for (const v of [0.18, 0.5, 0.82]) g.fillRect(0, v * s - 2, s, 4);
    g.fillStyle = "rgba(70,50,25,0.6)";
    g.fillRect(0, 0, 5, s);
  });

// ---- Radiator panel ----------------------------------------------------------------------
/**
 * ISS-type radiator face: white Z-93 / silver-Teflon coating on an aluminium honeycomb sheet,
 * coolant tubes every 25 cm bonded underneath (they show as faint raised lines), slight
 * mottling and handling marks. 1 m tile.
 */
export const radiatorTexture = () =>
  make("radiator", 512, (g, s) => {
    g.fillStyle = "#eeeeea";
    g.fillRect(0, 0, s, s);
    const r = rand(17);
    // Coating mottling: big soft patches, a few scuffs.
    for (let k = 0; k < 60; k++) {
      const x = r() * s, y = r() * s, rad = 20 + r() * 90;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      const d = r() > 0.5;
      grd.addColorStop(0, d ? "rgba(200,196,185,0.10)" : "rgba(255,255,255,0.12)");
      grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, 2 * rad, 2 * rad);
    }
    for (let k = 0; k < 40; k++) {
      g.fillStyle = "rgba(150,150,145,0.10)";
      g.fillRect(r() * s, r() * s, 1 + r() * 20, 1);
    }
    // Tube lines: a soft shadow on one side, a highlight on the other.
    for (let i = 0; i < 4; i++) {
      const x = (i + 0.5) * (s / 4);
      g.fillStyle = "rgba(160,165,170,0.45)";
      g.fillRect(x - 4, 0, 3, s);
      g.fillStyle = "rgba(255,255,255,0.9)";
      g.fillRect(x - 1, 0, 2, s);
    }
    // Sheet seams every metre, with rivet rows.
    g.fillStyle = "rgba(120,125,130,0.5)";
    g.fillRect(0, 0, s, 1.5);
    g.fillStyle = "rgba(110,115,120,0.55)";
    for (let x = 6; x < s; x += 16) g.fillRect(x, 4, 2, 2);
  });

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
    g.fillStyle = "#101010";
    g.fillRect(0, 0, s, 1);
  }, false);

/** Gold multi-layer insulation, wrinkled. */
export const mliTexture = (silver=false) =>
  make(silver ? "silver" : "mli", 512, (g, s) => {
    g.fillStyle = silver ? "#c4cad2" : "#b8862b";
    g.fillRect(0, 0, s, s);
    const r = rand(3);
    for (let k = 0; k < 900; k++) {
      const x = r() * s, y = r() * s, w = 8 + r() * 70, h = 2 + r() * 12;
      const light = r() > 0.5;
      g.fillStyle = silver ? (light ? "rgba(255,255,255,.25)" : "rgba(59,69,85,.18)") : light ? `rgba(255,226,140,${0.08 + r() * 0.2})` : `rgba(90,55,10,${0.08 + r() * 0.2})`;
      g.save();
      g.translate(x, y);
      g.rotate((r() - 0.5) * 1.2);
      g.fillRect(-w / 2, -h / 2, w, h);
      g.restore();
    }
    g.strokeStyle = silver ? "#626974" : "rgba(60,40,10,0.5)";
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

// Seams, recessed fasteners, witness marks and a small service label on
// replaceable exterior shielding. Painted metal, without exposed insulation.
export const shieldTexture = () => make("shield",512,(g,s)=>{
  g.fillStyle="#c9ced2";
  g.fillRect(0,0,s,s);
  const grad=g.createLinearGradient(0,0,s,0);
  grad.addColorStop(0,"#a4abb4");
  grad.addColorStop(0.026,"#eceff1");
  grad.addColorStop(0.06,"#e1e4e6");
  grad.addColorStop(0.96,"#d4d9dd");
  grad.addColorStop(1,"#a3abb4");
  g.fillStyle=grad;
  g.fillRect(5,5,s-10,s-10);
  g.lineWidth=3;
  g.strokeStyle="#59616b";
  g.strokeRect(2,2,s-4,s-4);
  for (let i=0;i<4;i++) {
    for(let j=25;j<s-25;j+=58){
      g.fillStyle="#7d8791";
      g.beginPath(); g.arc(j,15,4,0,Math.PI*2); g.fill();
      g.fillStyle="#edf0f2"; g.fillRect(j-2,12,4,3);
    }
    g.translate(s,0); g.rotate(Math.PI/2);
  }
  g.fillStyle="#526272"; g.fillRect(34,40,52,20);
  g.fillStyle="#f5f5ec";
  for(let i=0;i<9;i++) g.fillRect(38+i*5,45,1+i%3,10);
  g.fillStyle="#ca8b34"; g.fillRect(89,40,8,20);
});

export const carbonWeave = () => make("carbon",256,(g,s)=>{
  g.fillStyle="#20252c"; g.fillRect(0,0,s,s);
  for(let y=0;y<s;y+=8) for(let x=0;x<s;x+=8) {
    const cross = (x+y)%32<16;
    g.fillStyle=cross?"#444b52":"#323943";
    g.fillRect(x,y,8,8);
    g.fillStyle="rgba(170,190,205,.14)";
    g.fillRect(x+1,y+1,cross?6:1,cross?1:6);
  }
});
