import type { Vector3Tuple } from "three";

export type Stage = { offset:Vector3Tuple; start:number; end:number; attached?:boolean };
export const duration = 7.6;

/** Zero velocity and acceleration at both ends of a guided translation.
 * The last part of the travel is a slow approach to the mating face. */
export function travel(p:number,start:number,end:number){
  const u=Math.min(1,Math.max(0,(p-start)/Math.max(0.001,end-start)));
  return 1-u*u*u*(10-15*u+6*u*u);
}

export function docking(order:number,count:number,side:number,length:number):Stage {
  const start=0.02+0.65*order/Math.max(1,count-1);
  return {start,end:start+0.24,offset:[side*Math.max(1.4,Math.min(12,length*0.68)),0,0]};
}
