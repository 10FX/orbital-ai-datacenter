import { BATTERY_ORU, OPTICAL, RACK, type Placed, type WallItem } from "./dims";
import { SOLAR_ROOT } from "./mounting";
import type { Run, Service } from "./cableGeometry";

type V3 = [number,number,number];
export type Equipment = WallItem & {kind:"pump"|"bat"|"pmad"|"adcs"|"avio"};
const pair = (sign:number): Service => sign<0 ? "power" : "return";

// Coordinates on the two keyed sockets in blender/build_parts.py, after
// rotating the ORU's front (+Z) onto the outboard side of the panel (±X).
export function batteryLeads(side:number, panelX:number, y:number, z:number, d:number, drop:number, trayX=panelX, separation=0): Run[] {
  const face = panelX+side*d*(0.5+0.573/BATTERY_ORU.d);
  const loop = face+side*0.087;
  return [-1,1].map(sign => {
    const portZ=z-side*sign*0.084;
    const yTray=drop+sign*separation;
    return {service:pair(sign),radius:0.014,start:"plug",end:"tap",bend:0.054,
      points:[[face,y-0.105,portZ],[loop,y-0.105,portZ],[loop,yTray,portZ],[trayX,yTray,portZ]]};
  });
}

export function arrayFeeds(hz:number, wings:number, wingY:(i:number)=>number, feedX:number, pmad:Placed) {
  const runs: Run[]=[];
  for(const side of [1,-1]){
    const taps=Array.from({length:side>0?Math.ceil(wings/2):Math.floor(wings/2)},(_,i)=>wingY(i));
    if(!taps.length) continue;
    for(const sign of [-1,1]){
      const x=sign*0.296, z=side*(hz+0.123), y=sign*0.074;
      const service=pair(sign);
      const from=Math.min(y,...taps), to=Math.max(y,...taps);
      if(taps.length===1){
        // No distribution tee on a mast with only one motor.
        const track=feedX+sign*0.037, lane=side*(hz-0.095-sign*0.026);
        const drive=side*(hz+SOLAR_ROOT), v=pmad.v+sign*0.053;
        runs.push({service,radius:0.016,start:"plug",end:"plug",bend:0.055,
          points:[[sign*0.213,taps[0],drive],[x,taps[0],drive],[x,taps[0],z],[x,y,z],[x,y,lane],
            [track,y,lane],[track,v,lane],[track,v,pmad.u+side*0.118]]});
        continue;
      }
      runs.push({service,radius:0.019,start:"tap",end:"tap",spacing:0.9,
        points:[[x,from,z],[x,to,z]]});
      for(const tap of taps) {
        runs.push({service,radius:0.016,bend:0.053,end:"plug",
          points:[[x,tap,z],[x,tap,side*(hz+SOLAR_ROOT)],[sign*0.213,tap,side*(hz+SOLAR_ROOT)]]});
      }
      // Two separate wall penetrations. The two sides enter opposite ends
      // of the junction box, with the return offset from the feed.
      const track=feedX+sign*0.037;
      const laneZ=side*(hz-0.095-sign*0.026);
      runs.push({service,radius:0.019,bend:0.08,start:"tap",end:"plug",
        points:[[x,y,z],[x,y,laneZ],[track,y,laneZ],[track,pmad.v+sign*0.053,laneZ],
          [track,pmad.v+sign*0.053,pmad.u+side*0.118]]});
    }
  }
  return runs;
}

export function wallLeads(hx:number,hy:number,hz:number,items:Equipment[],placed:Placed[],layers:number[],layerAt:(i:number)=>number,wheelScale:number) {
  const runs: Run[]=[];
  const top=hy-0.073;
  const spine=-hz+0.073;
  // A common corner duct links the backplanes, one trunk under each shelf.
  runs.push({service:"power",radius:0.024,start:"plug",end:"tap",
    points:[[-hx+0.1,top,spine],[-hx-layers.at(-1)!-0.04,top,spine]]});
  for(const layer of layers){
    const x=-hx-layer-0.045;
    runs.push({service:"power",radius:0.021,start:"tap",end:"tap",
      points:[[x,top,spine],[x,-hy+0.065,spine]]});
  }
  const shelves=new Map<string,{x:number,y:number,end:number}>();
  items.forEach((it,i)=>{
    const {v,u}=placed[i];
    const x=-hx-layerAt(i)-0.02;
    const drop=v-it.h/2-0.066;
    // Feed-throughs are inside the mounting plate. Route across the back
    // of a row only once, even if several boxes share that row.
    const key=x+":"+drop.toFixed(5);
    const reach=it.kind==="bat"?0.084:it.kind==="pmad"?it.w/2+0.049:0;
    shelves.set(key,{x:x-0.025,y:drop,end:Math.max(shelves.get(key)?.end??spine,u+reach)});
    if(it.kind==="bat"){
      runs.push(...batteryLeads(-1,x,v,u,it.d,drop,x-0.025));
    } else if(it.kind==="pmad"){
      // Pick up both converter studs above the heat sink.
      for(const s of [-1,1]) {
        const channel=u+s*(it.w/2+0.049);
        const port=u+s*it.w*0.3;
        const face=x-it.d/2;
        runs.push({service:pair(s),radius:0.013,start:"plug",end:"tap",bend:0.045,
          points:[[face,v+it.h/2+0.056,port],[face,v+it.h/2+0.121,port],
            [face,v+it.h/2+0.121,channel],[face,drop,channel],[x-0.025,drop,channel]]});
      }
    } else {
      const cmg=it.kind==="adcs" && it.w>1;
      const out=it.kind==="pump"?0.06:it.kind==="adcs"?(cmg?0.145:0.05*wheelScale):it.d/2;
      const edge=it.kind==="pump"?0.55:it.kind==="adcs"?(cmg?0.255:0.284*wheelScale):it.h/2;
      const port=it.kind==="pump"?u-0.24:cmg?u-0.3:u;
      runs.push({service:it.kind==="avio"?"data":"return",radius:it.kind==="adcs"&&!cmg?0.011*wheelScale:0.014,start:"tap",end:"plug",bend:0.036,
        points:[[x-0.025,drop,u],[x-out,drop,u],[x-out,drop,port],[x-out,v-edge,port]]});
    }
  });
  for(const {x,y,end} of shelves.values()) {
    runs.push({service:"return",radius:0.018,start:"tap",end:"sleeve",points:[[x,y,spine],[x,y,end]]});
  }
  return runs;
}

export function rackFeeds(feedX:number,trayY:number,pmad:Placed,rackPos:V3[],cols:number) {
  const runs:Run[]=[];
  const rows=rackPos.filter((_,i)=>i%cols===0).map(([,,z])=>z-RACK.d/2-0.20);
  runs.push({service:"power",radius:0.025,start:"plug",end:"tap",
    points:[[feedX,pmad.v-0.104,pmad.u],[feedX,trayY,pmad.u]]},
    {service:"power",radius:0.025,start:"tap",end:"tap",
    points:[[feedX,trayY,Math.min(pmad.u,...rows)],[feedX,trayY,Math.max(pmad.u,...rows)]]});
  rows.forEach((z,i)=>{
    const x=rackPos[Math.min((i+1)*cols,rackPos.length)-1][0];
    runs.push({service:"power",radius:0.023,start:"tap",end:"tap",points:[[feedX,trayY,z],[x,trayY,z]]});
  });
  rackPos.forEach(([x,y,z],i)=>{
    const back=z-RACK.d/2;
    const lane=rows[Math.floor(i/cols)];
    runs.push({service:"power",radius:0.016,start:"tap",end:"plug",bend:0.048,
      points:[[x,trayY,lane],[x,y+0.156,lane],[x,y+0.156,back-0.009]]});
  });
  return runs;
}

// The manifolds branch at T fittings. Only one spine per fluid, independent
// of rack count. The visible loop outside the bus remains when covers close.
export function coolantRuns(hx:number,hy:number,pump:Placed,headerY:number,
  rackPos:V3[],cols:number,rackTop:(i:number)=>number,roots:V3[],open:boolean) {
  const runs: Run[]=[];
  for(const s of [-1,1]){
    const service=s<0?"supply":"hot";
    const main=-hx+(s<0?0.25:0.39), z=s*0.15;
    const portZ=pump.u+(s<0?0:-0.3);
    const portY=pump.v+s*0.75;
    const turnY=portY+s*0.11;
    runs.push({service,radius:0.027,bend:0.055,start:"plug",end:"tap",
      points:[[-hx-0.24,portY,portZ],[-hx-0.24,turnY,portZ],[main,turnY,portZ],[main,turnY,z]]});
    const ends:number[]=[];
    for(const side of [-1,1]){
      const xs=roots.filter(p=>Math.sign(p[1])===side).map(p=>p[0]);
      if(!xs.length) continue;
      const y=side*(hy+0.12);
      ends.push(y);
      runs.push({service,radius:0.035,start:"tap",end:"tap",
        points:[[Math.min(main,...xs),y,z],[Math.max(main,...xs),y,z]]});
      for(const x of xs) runs.push({service,radius:0.026,start:"tap",end:"plug",
        points:[[x,y,z],[x+s*0.11,y,z],[x+s*0.11,y+side*0.20,side*0.14]]});
    }
    const trunkY=hy-(s<0?0.15:0.28);
    runs.push({service,radius:0.035,start:"tap",end:"tap",points:[
      [main,Math.min(turnY,trunkY,...ends),z],[main,Math.max(turnY,trunkY,...ends),z]]});
    if(!open) continue;
    const lanes:number[]=[];
    const y=headerY+(s<0?0:0.12);
    rackPos.forEach(([cx,,cz],i)=>{
      const x=cx+s*(RACK.w/2-0.07), back=cz-RACK.d/2+0.04;
      const lane=back-(s<0?0.1:0.18);
      if(i%cols===0) lanes.push(lane);
      if((i+1)%cols===0 || i===rackPos.length-1) {
        runs.push({service,radius:0.035,start:"tap",end:"tap",
          points:[[main,trunkY,lane],[main,y,lane],[x,y,lane]]});
      }
      runs.push({service,radius:0.02,start:"plug",end:"tap",bend:0.065,
        points:[[x,rackTop(i),back],[x,y,back],[x,y,lane]]});
    });
    runs.push({service,radius:0.035,start:"tap",end:"tap",
      points:[[main,trunkY,Math.min(z,...lanes)],[main,trunkY,Math.max(z,...lanes)]]});
  }
  return runs;
}

// Front row of sockets on the optical terminal base. Dimensions include
// the catalogue scale applied to the nominal 0.31 x 0.29 x 0.47 m GLB.
export function terminalPort(depth:number,height:number) {
  return {z:depth*OPTICAL.socketZ/OPTICAL.d, y:height*OPTICAL.socketY/OPTICAL.h};
}

// Optical downlink bracket. Local +Z points down to Earth. The fixed
// connector therefore faces down too. Route the drop clear of the glass.
export const groundOptic = { y:-0.255, z:-0.075, dims:[0.35,0.35,0.5] as V3 };
export function groundDrop(x:number,optical:boolean):Run {
  const {y,z,dims}=groundOptic;
  const port=terminalPort(dims[1],dims[2]);
  return {service:"data",radius:0.013,start:"tap",end:"plug",
    points:optical ? [[x,0,0.129],[x+0.259,0,0.129],[x+0.259,-0.10,0.129],
      [x+0.259,-0.10,z+port.y],[x+0.259,-0.47,z+port.y],[x,-0.47,z+port.y],[x,y-port.z,z+port.y]]
      : [[x,0,0.129],[x,0,0.264],[x,-0.073,0.264],[x,-0.073,0.2]]};
}

export function linkRuns(hx:number,hy:number,hz:number,terminals:{x:number;side:number;z:number}[],depth:number,height:number) {
  const port=terminalPort(depth,height);
  const runs:Run[]=[];
  for(const side of [-1,1]){
    const sockets=terminals.filter(p=>p.side===side);
    if(!sockets.length) continue;
    const xs=sockets.map(p=>p.x);
    const y=hy+0.01;
    const lane=side*(hz-0.35+port.z+0.088);
    runs.push({service:"data",radius:0.017,start:"tap",end:"tap",points:[
      [Math.min(-hx,...xs),y,lane],[Math.max(-hx,...xs),y,lane]]},
      {service:"data",radius:0.017,start:"plug",end:"tap",points:[[-hx,hy-0.145,lane],[-hx,y,lane]]});
    for(const p of sockets) runs.push({service:"data",radius:0.012,start:"plug",end:"tap",bend:0.042,
      points:[[p.x,hy+0.066+port.y,p.z+side*port.z],[p.x,hy+0.066+port.y,lane],[p.x,y,lane]]});
  }
  return runs;
}
