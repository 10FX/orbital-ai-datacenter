// Procedural textures for the satellite model, drawn once on a canvas (no downloads).
// Each texture covers 1 m x 1 m; parts set `repeat` to their size in metres so the
// cells, tubes and blankets keep their real dimensions whatever the part's size.
import * as THREE from "three";

const cache = new Map<string, THREE.CanvasTexture>();

function make(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, srgb = true, height = size) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = height;
  draw(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

// Coating tint only. Specular highlights follow the lighting and curved glass.
export const opticalWindow = () => make("opticalWindow",256,(g,s)=>{
  const grad=g.createLinearGradient(0,0,s*.45,s);
  grad.addColorStop(0,"#367fa7");
  grad.addColorStop(.48,"#65e4ed");
  grad.addColorStop(1,"#b8f7fd");
  g.fillStyle=grad;
  g.fillRect(0,0,s,s);
  const edge=g.createRadialGradient(s/2,s/2,s*.31,s/2,s/2,s*.51);
  edge.addColorStop(0,"#024d7a00");
  edge.addColorStop(.77,"#06457c20");
  edge.addColorStop(1,"#011426db");
  g.fillStyle=edge;
  g.fillRect(0,0,s,s);
});

export const opticalLabel = () => make("opticalLabel",320,g=>{
  g.fillStyle="#26282c"; g.fillRect(0,0,320,128);
  g.fillStyle="#ffd64b"; g.fillRect(126,6,188,116);
  g.beginPath(); g.moveTo(61,6); g.lineTo(117,116); g.lineTo(6,116); g.fill();
  g.strokeStyle=g.fillStyle="#131722"; g.lineWidth=4;
  for(let i=0;i<12;i++){
    const a=2*Math.PI*i/12;
    g.beginPath(); g.moveTo(52,83); g.lineTo(52+23*Math.cos(a),83+23*Math.sin(a)); g.stroke();
  }
  g.fillRect(50,81,42,5);
  g.font="bold 25px sans-serif"; g.fillText("LASER",141,40);
  for(let i=0;i<4;i++) g.fillRect(142,55+i*15,i===3?116:154,6);
},true,128);

// Overlapping helical tow bands on the domes and hoop windings on the barrel.
export const filamentWinding=()=>make("filament-winding",512,(g,w)=>{
  const random=rand(48);
  g.fillStyle="#333840";g.fillRect(0,0,w,w);
  for(const slope of [-1,1]){
    for(let i=-32;i<64;i++){
      const v=i*16;
      g.beginPath();g.moveTo(0,v);g.lineTo(w,v+w*slope);
      g.lineWidth=15;
      g.strokeStyle=i%2?"#0c0f1766":"#68708044";g.stroke();
      g.lineWidth=.9;g.strokeStyle="#b3bfca45";g.stroke();
    }
  }
  for(let y=0;y<w;y++){
    g.fillStyle=random()>.5?"#b1bbc21d":"#02071632";g.fillRect(0,y,w,1);
    if(!(y%16)){g.fillStyle="#171820aa";g.fillRect(0,y,w,2);}
  }
});

// Hardware faceplates are painted once and repeated per plug-in module.
// Keep the connector apertures, pin rows and screw heads in one texture.
export const flightCard=(power:boolean)=>make(power?"dist-card":"obc-card",192,(g,w)=>{
  g.fillStyle=power?"#607286":"#bbc1c4";g.fillRect(0,0,w,640);
  for(const x of [6,166]){
    g.fillStyle="#424d56";g.fillRect(x,0,20,640);
    g.fillStyle="#d8dee0";g.fillRect(x+4,0,15,640);
    for(const y of [26,101,539,614]){
      g.fillStyle="#272c31";g.beginPath();g.arc(x+10,y,6,0,2*Math.PI);g.fill();
    }
  }
  for(let j=0;j<(power?3:4);j++){
    const y=95+j*(power?177:129);
    g.fillStyle="#263039";g.fillRect(34,y,124,80);
    g.fillStyle="#daa95c";g.fillRect(39,y+6,114,68);
    g.fillStyle="#201e21";g.fillRect(51,y+16,90,48);
    g.fillStyle="#efcb86";
    for(let a=0;a<7;a++)for(let b=0;b<3;b++)
      g.fillRect(56+a*12+b%2*4,y+24+b*13,5,5);
    g.fillStyle="#f3f1e4";g.fillRect(35,y+88,64,25);
    g.fillStyle="#131725";g.font="bold 20px monospace";g.fillText("J0"+(j+1),44,y+108);
  }
  g.fillStyle="#202731";g.fillRect(31,13,130,48);
  g.fillStyle="#ecf1f3";g.font="bold 25px monospace";g.fillText(power?"DIST":"OBC",45,46);
},true,640);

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
    // Paired interconnects and row registration tabs in the edge strip.
    for(let j=0;j<SOLAR_ROWS;j++){
      const y=SOLAR_EDGE+(j+.5)*(s-2*SOLAR_EDGE)/SOLAR_ROWS;
      for(const x of [2,s-SOLAR_EDGE+2]){
        g.fillStyle=j%4?"#a18050":"#e7c491";
        g.fillRect(x,y-5,SOLAR_EDGE-4,10);
      }
    }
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
    g.fillStyle = "#dce1e1";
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
    // Bonded tile joints are staggered across the coolant paths.
    for(let i=0;i<4;i++){
      const x=i*s/4;
      g.fillStyle="#6e787f69";g.fillRect(x,0,1.3,s);
      for(let j=0;j<2;j++)g.fillRect(x,(j+.25*(i%2))*s/2,s/4,1.15);
      g.fillStyle="#ffffffaa";g.fillRect(x+2,0,1,s);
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

/** One 1U fascia in the physical front-face aspect ratio. The three
 * channels share the same tooling, so recessed ports and LEDs line up. */
export function trayTexture(kind:"compute"|"switch"|"power",channel:"paint"|"led"|"height"="paint") {
  return make("face-"+kind+channel,1536,(g,w)=>{
    const glow=channel==="led", bump=channel==="height";
    const paint=(c:string,depth=140)=>glow?"#000":bump?"rgb("+depth+","+depth+","+depth+")":c;
    function rect(x:number,y:number,b:number,h:number,c:string,d=140){
      g.fillStyle=paint(c,d);g.fillRect(x,y,b,h);
    }
    function lamp(x:number,y:number,c:string){
      rect(x-3,y-3,13,16,"#080a0b",70);
      g.fillStyle=bump?"#999":c;g.fillRect(x,y,7,10);
    }
    const finish=g.createLinearGradient(0,0,0,128);
    ["#737e86","#434d56","#232c36","#3a4148","#151b21"].forEach((c,i)=>finish.addColorStop([0,.09,.63,.94,1][i],paint(c)));
    g.fillStyle=finish;g.fillRect(0,0,w,128);
    const r=rand(123);
    if(!glow&&!bump){
      for(let j=0;j<1450;j++){
        g.fillStyle=r()<0.5?"#ffffff0b":"#00000012";
        g.fillRect(r()*w,r()*128,r()*160,.85);
      }
    }
    const vent=(left:number,right:number)=>{
      rect(left-3,14,right-left+9,99,"#242b32",120);
      for(let j=0;j<6;j++) for(let x=left+8+(j%2)*8;x<right;x+=16){
        const y=26+j*15;
        g.fillStyle=paint("#090d12",25);
        g.beginPath();
        for(let i=0;i<6;i++) g.lineTo(x+7.5*Math.sin(i*Math.PI/3),y+7.5*Math.cos(i*Math.PI/3));
        g.closePath();g.fill();
        rect(x-3,y+6,6,1,"#a4a8aa",167);
      }
    };
    const port=(x:number,y:number,b:number,h:number,id:number)=>{
      rect(x-3,y-3,b+6,h+7,"#0a1116",68);
      rect(x,y,b,h,"#9ba6af",210);
      rect(x+3,y+3,b-6,h-6,"#393e46",135);
      rect(x+6,y+5,b-12,h-12,"#070b10",20);
      for(let i=0;i<10;i++) rect(x+8+i*(b-16)/10,y+h-14,2,6,"#bc9054",70);
      rect(x+9,y+h-5,b-18,4,id%2?"#838f94":"#678697",177);
    };
    if(kind==="compute"){
      vent(90,697);
      rect(725,15,113,97,"#1b252e",115);
      for(let j=0;j<2;j++) port(742,25+j*44,77,32,j);
      for(let j=0;j<4;j++){
        const x=871+140*j;
        port(x,29,111,62,j);
        lamp(x,101,j===2?"#ffb034":"#65fbb2");
        rect(x+16,101,64,7,"#15191d",55);
        rect(x+17,102,38,5,"#798897",126);
      }
      lamp(1431,33,"#79caff");lamp(1431,58,"#61ff8c");
    } else if(kind==="switch"){
      for(let i=0;i<16;i++){
        const x=95+i*81+Math.floor(i/4)*24;
        port(x,32,63,59,i);
        if(i%5!==3) lamp(x+3,101,i%3?"#5ee9ae":"#7bc6ff");
        rect(x+5,11,45,6,"#b7bfc5");
      }
    } else {
      for(let i=0;i<6;i++){
        const x=87+i*228;
        rect(x,4,223,119,"#090d10",50);
        rect(x+4,7,216,112,"#8a949c",184);
        vent(x+12,x+119);
        port(x+137,32,65,57,i);
        lamp(x+142,100,"#76fb95");
      }
    }
    for(const x of [10,1464]){
      rect(x,6,61,116,"#151a20",115);
      rect(x+6,23,49,82,"#0c1014",62);
      for(const y of [10,102]){
        rect(x+24,y,14,13,"#b1b8c0",194);
        rect(x+26,y+5,11,3,"#252f34",134);
      }
    }
  },channel!=="height",128);
}

/** Solder mask and plated pads, aligned across the compute backplane. */
export const pcbTexture=()=>make("liquid-board",1024,(g,w)=>{
  g.fillStyle="#113a33"; g.fillRect(0,0,w,w);
  const r=rand(711);
  for(let bank=0;bank<12;bank++){
    const x=bank*88+9;
    for(let i=0;i<16;i++){
      const y=145+Math.floor(bank%3)*87+i*4;
      const left=x+i*4;
      g.strokeStyle=i%3?"#28564a":"#336649";
      g.lineWidth=1.5;
      g.beginPath();g.moveTo(left,0);g.lineTo(left,y);
      g.lineTo(left+52,y+52); g.lineTo(left+52,744-i*4);
      g.lineTo(left,796-i*4);g.lineTo(left,w);g.stroke();
      for(const row of [y-12,762-i*4]){
        g.fillStyle="#b6a770";g.fillRect(left-1,row-2,3,4);
      }
    }
  }
  g.font="9px monospace";
  for(let j=0;j<90;j++){
    const x=Math.floor(r()*975),y=Math.floor(r()*992);
    g.strokeStyle="#99aa9c";g.lineWidth=0.8;
    g.strokeRect(x,y,26,12);
    g.fillStyle="#c5cec2";g.fillText("R"+(200+j),x,y-3);
    for(let i=0;i<3;i++){
      g.fillStyle="#a4aaa2";g.fillRect(x+3+i*8,y+1,4,10);
      g.fillStyle="#182223";g.fillRect(x+3+i*8,y+3,4,6);
    }
  }
});

export const rackSide=()=>make("rack-service-cover",768,(g,w)=>{
  const grad=g.createLinearGradient(0,0,w,w);
  grad.addColorStop(0,"#65717c");grad.addColorStop(.24,"#414a55");grad.addColorStop(1,"#222830");
  g.fillStyle=grad;g.fillRect(0,0,w,w);
  for(const x of [12,756]){
    for(let i=0;i<6;i++){
      const y=22+i*144;
      g.fillStyle="#101216";g.beginPath();g.arc(x,y,5,0,Math.PI*2);g.fill();
      g.fillStyle="#adb8bb";g.fillRect(x-2,y-2,4,3);
    }
  }
  for(const x of [69,104,636,671]){
    g.fillStyle="#101820";g.fillRect(x,64,21,638);
    g.fillStyle="#586472";g.fillRect(x+2,66,21,635);
    g.fillStyle="#39424d";g.fillRect(x+3,66,18,635);
  }
  g.fillStyle="#cdd2ce";g.fillRect(468,58,120,59);
  g.fillStyle="#131619";g.font="bold 13px monospace";g.fillText("COMPUTE / LC",477,75);
  const r=rand(913);
  for(let i=0;i<33;i++)g.fillRect(476+i*3,84,r()*2.2+.65,22);
  g.fillStyle="#eea331";g.fillRect(469,124,119,9);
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
