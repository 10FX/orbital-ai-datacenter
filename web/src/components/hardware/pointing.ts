import { Vector3, type Group, type Scene } from "three";

export interface Terminal {
  base:Group; yaw:Group; tilt:Group; aperture:Group;
  azRate:number; elRate:number; neighbour?:number;
}
// The station and the workshop can coexist. Only live mounts in the current
// scene participate, including those brought in by the distance-based LOD.
export const mounts = new WeakMap<Scene,Set<Terminal>>();

export function aimAngles(direction:Vector3){
  const pitch=Math.atan2(direction.y,Math.hypot(direction.x,direction.z));
  const yaw=Math.atan2(direction.x,direction.z);
  // Head clearance above the bridge and between the bearing cheeks.
  return {yaw,pitch,reachable:pitch>=-0.37 && pitch<=0.62};
}
export function angleDelta(target:number,current:number){
  return Math.atan2(Math.sin(target-current),Math.cos(target-current));
}

// Acceleration- and speed-limited drive, radians and seconds. Use the short
// path at the azimuth seam and brake before the target, even on a slow frame.
export function servo(error:number,rate:number,dt:number){
  const accel=2.4;
  const speed=Math.sign(error)*Math.min(0.85,Math.sqrt(2*accel*Math.abs(error)),6*Math.abs(error));
  const v=rate+Math.max(-accel*dt,Math.min(accel*dt,speed-rate));
  const step=v*dt;
  if(Math.abs(error)<1e-6 || (step*error>0 && Math.abs(step)>=Math.abs(error))) return {step:error,rate:0};
  return {step,rate:v};
}
export function point(t:Terminal,az:number,el:number,dt:number,instant:boolean){
  const yaw=t.yaw.rotation, tilt=t.tilt.rotation;
  const da=angleDelta(az,yaw.y), de=-el-tilt.x;
  const a=instant?{step:da,rate:0}:servo(da,t.azRate,dt);
  const b=instant?{step:de,rate:0}:servo(de,t.elRate,dt);
  t.azRate=a.rate; t.elRate=b.rate;
  yaw.y+=a.step;
  tilt.x=Math.max(-0.62,Math.min(0.37,tilt.x+b.step));
  return {moved:Math.abs(a.step)+Math.abs(b.step)>1e-9,
    locked:Math.abs(angleDelta(az,yaw.y))<0.0007 && Math.abs(el+tilt.x)<0.0007};
}

// Low-rate optical checkout while awaiting assignment. The source stays dark.
export function checkout(seconds:number,index:number) {
  const phase=seconds*0.49+index*1.53;
  return {yaw:0.39*Math.sin(phase),pitch:0.14+0.12*Math.sin(phase*1.7)};
}
