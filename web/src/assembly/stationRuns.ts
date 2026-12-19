import { BATTERY_ORU } from "../components/hardware/dims";
import { batteryLeads } from "../components/hardware/satelliteRuns";
import type { Run, Service } from "../components/hardware/cableGeometry";
import { PALLET_GAP, type palletLayout } from "./interfaces";

// Local to the pallet, on the outside of its mounting plate. Keep positive
// and return in separate channels through the 15 cm gaps between ORU rows.
export function palletRuns(side:number,depth:number,len:number,width:number,bays:ReturnType<typeof palletLayout>) {
  const panel=side*depth/2;
  const runs: Run[]=[];
  const dz=BATTERY_ORU.w+0.1;
  const colZ=(i:number)=>(i%bays.cols-(bays.cols-1)/2)*dz;
  const drop=(i:number)=>bays.y(i)-0.335;
  const tray=panel+side*0.052;
  for(let i=0;i<bays.count;i++) {
    runs.push(...batteryLeads(side,panel,bays.y(i),colZ(i),BATTERY_ORU.d,drop(i),tray,0.029));
  }
  for(const sign of [-1,1]){
    const service=sign<0?"power":"return";
    const edge=-side*sign*(width/2-0.09);
    const top=len/2+0.054;
    const stud=-side*sign*0.36;
    const x=panel+side*0.30;
    runs.push({service,radius:0.021,bend:0.067,start:"tap",end:"plug",
      points:[[tray,drop(0)+sign*0.029,edge],[tray,top,edge],[x,top,edge],[x,top,stud],[x,len/2-0.084,stud]]});
    for(let i=0;i<bays.count;i+=bays.cols){
      const last=edge<0 ? Math.min(i+bays.cols,bays.count)-1 : i;
      const y=drop(i)+sign*0.029;
      runs.push({service,radius:0.018,start:"tap",end:"tap",
        points:[[tray,y,edge],[tray,y,colZ(last)-side*sign*0.084]]});
    }
  }
  return runs;
}

// Mast bases share paired trunks on each of the two longitudinal members.
export function wingRuns(solar:boolean,side:number,width:number,pairs:number,at:(i:number)=>number) {
  const runs:Run[]=[];
  for(const s of [-1,1]) for(const t of [-1,1]){
    const service:Service=solar ? (t>0?"power":"return") : (t>0?"hot":"supply");
    const z=s*(width/2-0.18), x=t*0.19;
    const ys=Array.from({length:pairs},(_,j)=>at(j)+t*0.2);
    const port=t*0.12;
    runs.push({service,radius:0.034,spacing:1.55,start:"sleeve",end:"sleeve",
      points:[[x,Math.min(port,...ys),z],[x,Math.max(port,...ys),z]]},
      {service,radius:0.034,start:"tap",end:"plug",points:[[x,port,z],[side*(width/2+PALLET_GAP),port,z]]});
    for(const y of ys){
      runs.push({service,radius:solar?0.022:0.03,bend:0.09,start:"tap",end:"sleeve",
        points:[[x,y,z],[0,y,z],[0,y,s*width/2]]});
    }
  }
  return runs;
}
