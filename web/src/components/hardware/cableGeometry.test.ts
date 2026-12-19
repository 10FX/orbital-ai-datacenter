import { expect, test } from "vitest";
import { Vector3 } from "three";
import { centreline, harnessGeometry, type Run } from "./cableGeometry";
import { BATTERY_ORU, RACK } from "./dims";
import { SOLAR_ROOT, terminalRails } from "./mounting";
import { arrayFeeds, batteryLeads, coolantRuns, groundDrop, groundOptic, linkRuns, terminalPort, rackFeeds, wallLeads } from "./satelliteRuns";
import { palletLayout } from "../../assembly/interfaces";
import { palletRuns, wingRuns } from "../../assembly/stationRuns";

test("optical leads mate with the stationary sockets on both rails and the nadir bracket",()=>{
  const sockets=terminalRails(4,0.31,1.31);
  const runs=linkRuns(1.2,1.57,1.31,sockets,0.29,0.47);
  for(const {x,z,side} of sockets){
    const from=new Vector3(x,1.57+0.066+0.023,z+side*0.112);
    expect(runs.some(r=>r.start==="plug" && new Vector3(...r.points[0]).distanceTo(from)<1e-6)).toBe(true);
  }
  const {dims,y,z}=groundOptic;
  const port=terminalPort(dims[1],dims[2]);
  const points=groundDrop(0,true).points;
  expect(points.at(-1)).toEqual([0,y-port.z,z+port.y]);
  expect(points.at(-2)![1]).toBeLessThan(y-port.z);
});

const elbow:Run={service:"supply",radius:0.02,start:"plug",end:"plug",
  points:[[0,0,0],[1,0,0],[1,0,0],[1,1,0]]};
const pmad={u:-0.35,v:-0.8,out:0.2};

test.each([false,true])("tangent elbows preserve the plugs at both detail levels (fine %s)",fine=>{
  const path=centreline(elbow,fine);
  expect(path[0].toArray()).toEqual([0,0,0]);
  expect(path.at(-1)?.toArray()).toEqual([1,1,0]);
  for(const p of path.slice(1,-1)){
    expect(p.distanceTo(new Vector3(0.9,0.1,0))).toBeCloseTo(0.1,7);
  }
  expect(centreline({...elbow,points:[[1,0,0],[1,0,0]]},fine)).toEqual([]);
});

test("straight spans cost the same regardless of length, except for retaining bands",()=>{
  const cost=(length:number,fine:boolean)=>{
    const g=harnessGeometry([{...elbow,spacing:0,points:[[0,0,0],[0,length,0]]}],fine);
    const count=g.index!.count;
    g.dispose();
    return count;
  };
  expect(cost(2,true)).toBe(cost(200,true));
  expect(cost(2,false)).toBeLessThan(cost(2,true));
});

test.each([-1,1])("battery leads hit the rotated and depth-scaled socket pair on side %s",side=>{
  for(const d of [BATTERY_ORU.d,0.47]){
    const [feed,back]=batteryLeads(side,side*0.25,1,0,d,0.64);
    expect(feed.points[0][0]).toBeCloseTo(side*(0.25+d*(0.5+0.573/1.04)),6);
    expect(feed.points[0][1]).toBeCloseTo(0.895);
    expect(feed.points[0][2]).toBeCloseTo(side*0.084);
    expect(back.points[0][2]).toBeCloseTo(-side*0.084);
  }
  const bays=palletLayout(6,3,83);
  const runs=palletRuns(side,0.6,6,3,bays);
  const sockets=runs.filter(r=>r.start==="plug");
  expect(sockets).toHaveLength(2*bays.count);
  // Every lead lands on its own polarity's horizontal collector.
  for(const r of sockets) {
    const [x,y,z]=r.points.at(-1)!;
    expect(runs.some(t=>t.service===r.service && t.points.length===2 &&
      t.points.every(p=>p[0]===x && p[1]===y) && (z-t.points[0][2])*(z-t.points[1][2])<=0)).toBe(true);
  }
  expect(runs.filter(r=>r.end==="plug").map(r=>r.points.at(-1)![2])).toEqual([side*0.36,-side*0.36]);
});

test.each([1,2,3,4,11])("%i solar wings each have two drive feeds, including the last odd mast",n=>{
  const feeds=arrayFeeds(2,n,i=>i*4-2,-0.75,pmad);
  const drives=feeds.flatMap(run=>[run.points[0],run.points.at(-1)!])
    .filter(([x,,z])=>Math.abs(x)===0.213 && Math.abs(z)===2+SOLAR_ROOT);
  expect(drives).toHaveLength(2*n);
  expect(drives.filter(p=>p[2]>0)).toHaveLength(2*Math.ceil(n/2));
});

test("three racks in a partial row keep individual connections and one coolant spine per fluid",()=>{
  const racks:[number,number,number][]=[[-0.36,-1,0.75],[0.36,-1,0.75],[-0.36,-1,-1.068]];
  const power=rackFeeds(-1.1,-0.96,pmad,racks,2).filter(r=>r.end==="plug");
  expect(power).toHaveLength(3);
  expect(power[2].points.at(-1)![2]).toBeCloseTo(racks[2][2]-RACK.d/2-0.009,6);
  const heat=coolantRuns(1.2,1.58,pmad,1.25,racks,2,i=>i===2?0.3:1,[[0,1.7,0],[0,-1.7,0]],true);
  for(const service of ["supply","hot"]){
    const taps=heat.filter(r=>r.service===service && r.radius===0.02);
    expect(taps.map(r=>r.points[0][1])).toEqual([1,1,0.3]);
    expect(heat.filter(r=>r.service===service && r.points.length===2 && r.points[0][1]<-1.69 && r.points[1][1]>1.69)).toHaveLength(1);
  }
});

test("all swept assemblies produce finite indexed geometry and unit normals",()=>{
  const runs=[
    ...wingRuns(false,-1,3,5,i=>i*3-6),...palletRuns(1,0.65,7,3,palletLayout(7,3,160)),
    ...wallLeads(0.86,1.6,1.31,[{kind:"adcs",w:0.57,h:0.57,d:0.24}],[pmad],[0],()=>0,0.055/0.21),
    ...arrayFeeds(1.3,1,()=>0,-0.75,pmad),...arrayFeeds(1.3,6,i=>i*2-2,-0.75,pmad),
    ...linkRuns(0.86,1.57,1.31,terminalRails(5,0.31,1.31),0.29,0.47),
  ];
  for(const fine of [true,false]){
    const g=harnessGeometry(runs,fine);
    const n=g.getAttribute("normal");
    expect(g.index!.array.every(i=>i<n.count)).toBe(true);
    for(const attr of ["position","color","normal"]){
      expect(g.getAttribute(attr).array.every(Number.isFinite)).toBe(true);
    }
    const v=new Vector3();
    let error=0;
    for(let i=0;i<n.count;i++) error=Math.max(error,Math.abs(v.fromBufferAttribute(n,i).length()-1));
    expect(error).toBeLessThan(0.00001);
    g.dispose();
  }
});
