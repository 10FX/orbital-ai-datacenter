// Service runs in local metres. The endpoints are the mating faces of the
// sockets, so changing a bend or a detail level never moves a connection.
import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";

type V3 = [number,number,number];
const colours = {
  power: "#da7626", return: "#383f4c", data: "#487d92",
  supply: "#427cc0", hot: "#bd4837", gas: "#949fab", tether: "#eddfbd",
  metal: "#bfc9d3", dark: "#252d36", tag: "#f7edd1", brass: "#bd8d4a",
};
type Finish = keyof typeof colours;
export type Service = Exclude<Finish,"metal"|"dark"|"tag"|"brass">;
type Fitting = "plug"|"tap"|"sleeve";
export interface Run {
  points: V3[];
  service: Service;
  radius: number;
  start?: Fitting;
  end?: Fitting;
  bend?: number;
  spacing?: number;
}
const palette = Object.fromEntries(Object.entries(colours).map(([k,v])=>[k,new Color(v)])) as Record<Finish,Color>;
const along = (a:Vector3,b:Vector3) => b.clone().sub(a).normalize();

// Sample the bends, never subdivide long straight portions of a truss.
// Limit each fillet to 42% of either leg. Consecutive elbows cannot overlap.
export function centreline(run:Run, fine:boolean) {
  const controls: Vector3[] = [];
  for (const p of run.points) {
    const v = new Vector3(...p);
    if (!controls.length || controls.at(-1)!.distanceToSquared(v)>1e-10) controls.push(v);
  }
  if (controls.length<2) return [];
  const path = [controls[0]];
  for(let i=1;i<controls.length-1;i++){
    const a=controls[i-1], p=controls[i], b=controls[i+1];
    const u=along(a,p), v=along(p,b);
    const angle=u.angleTo(v);
    if(angle<1e-4) continue;
    if(angle>Math.PI-1e-4) { path.push(p); continue; }
    const tangent=Math.tan(angle/2);
    const trim=Math.min((run.bend ?? 5*run.radius)*tangent,0.42*p.distanceTo(a),0.42*p.distanceTo(b));
    const axis=u.clone().cross(v).normalize();
    const offset=u.clone().cross(axis).multiplyScalar(trim/tangent);
    const centre=p.clone().addScaledVector(u,-trim).sub(offset);
    const steps=Math.max(2,Math.ceil(angle*(fine?3:1.75)));
    for(let j=0;j<=steps;j++) path.push(offset.clone().applyAxisAngle(axis,angle*j/steps).add(centre));
  }
  path.push(controls.at(-1)!);
  return path;
}

/** One indexed mesh per loom, including the metal, ferrules and colour codes.
 * Transport a radial axis along each curve to avoid twisting at vertical bends.
 * Each termination is built outward from its socket, in the local cable axis. */
export function harnessGeometry(runs:Run[],fine:boolean) {
  const positions:number[]=[], normals:number[]=[], colours:number[]=[], indices:number[]=[];
  const sides=fine?10:6;
  const circle=Array.from({length:sides},(_,i)=>[Math.cos(2*Math.PI*i/sides),Math.sin(2*Math.PI*i/sides)]);
  const radial=new Vector3(), cross=new Vector3(), normal=new Vector3(), v=new Vector3();

  function ring(p:Vector3,t:Vector3,r:number,look:Finish,join:boolean) {
    radial.addScaledVector(t,-radial.dot(t));
    if(radial.lengthSq()<1e-6) {
      if(Math.abs(t.x)<0.85) radial.set(1,0,0);
      else radial.set(0,0,1);
      radial.addScaledVector(t,-radial.dot(t));
    }
    radial.normalize();
    cross.crossVectors(t,radial);
    const offset=positions.length/3, c=palette[look];
    for(let i=0;i<sides;i++){
      const [x,y]=circle[i];
      normal.copy(radial).multiplyScalar(x).addScaledVector(cross,y);
      v.copy(p).addScaledVector(normal,r);
      positions.push(v.x,v.y,v.z);
      normals.push(normal.x,normal.y,normal.z);
      colours.push(c.r,c.g,c.b);
      if(join){
        const j=offset+i,k=offset+(i+1)%sides;
        indices.push(j-sides,k-sides,j,j,k-sides,k);
      }
    }
  }

  for(const run of runs){
    const path=centreline(run,fine);
    if(!path.length) continue;
    const r=run.radius;
    radial.set(0,0,0);
    for(let i=0;i<path.length;i++){
      const a=path[i-1], b=path[i+1], p=path[i];
      const axis=(!a?along(p,b):!b?along(a,p):along(a,p).add(along(p,b)).normalize());
      if(axis.lengthSq()<0.5) axis.copy(along(a,p));
      ring(p,axis,r,run.service,i>0);
      if(!a || !b){
        const root=positions.length/3-sides;
        for(let j=1;j<sides-1;j++){
          if(!a) indices.push(root,root+j+1,root+j);
          else indices.push(root,root+j,root+j+1);
        }
      }
    }

    function sleeve(p:Vector3,axis:Vector3,d:number,len:number,ra:number,rb:number,look:Finish,relief=true){
      const lo=p.clone().addScaledVector(axis,d), hi=lo.clone().addScaledVector(axis,len);
      if(fine && relief) ring(lo,axis,r*0.98,look,false);
      ring(lo,axis,r*ra,look,fine && relief);
      ring(hi,axis,r*rb,look,true);
      if(fine && relief) ring(hi,axis,r*0.98,look,true);
    }
    function plug(p:Vector3, q:Vector3, type?:Fitting) {
      if(!type) return;
      const axis=along(p,q);
      const step=Math.min(r,p.distanceTo(q)*(path.length===2?0.46:0.93)/(type==="plug"?4.8:1.6));
      const trim:Finish=run.service==="power"?"brass":"metal";
      if(type!=="plug"){
        sleeve(p,axis,0,step*1.6,type==="tap"?1.5:1.25,1.22,"metal");
        return;
      }
      // Flange, keyed shell, polarisation band and tapered strain relief.
      sleeve(p,axis,0,step*0.64,1.94,1.94,"dark");
      sleeve(p,axis,step*0.64,step*1.55,1.67,1.63,"metal");
      sleeve(p,axis,step*2.19,step*1.48,1.43,1.02,"dark");
      if(fine) {
        sleeve(p,axis,step*0.86,step*0.35,1.74,1.74,trim,false);
        sleeve(p,axis,step*1.65,step*0.34,1.69,1.69,run.service,false);
        sleeve(p,axis,step*2.65,step*0.2,1.39,1.39,"metal",false);
        sleeve(p,axis,step*4.12,step*0.52,1.05,1.05,"tag",false);
        if(run.service==="power" || run.service==="return" || run.service==="data"){
          // Twin ridges on the backshell and narrow polarity key on the cuff.
          sleeve(p,axis,step*1.29,step*.11,1.71,1.71,"dark",false);
          sleeve(p,axis,step*3.06,step*.18,1.32,1.32,run.service,false);
        }
      }
    }
    plug(path[0],path[1],run.start);
    plug(path.at(-1)!,path.at(-2)!,run.end);
    if(!fine || run.spacing===0) continue;
    // Retaining bands stay on straight runs, clear of sockets and elbows.
    for(let i=1;i<path.length;i++){
      const a=path[i-1], b=path[i], length=a.distanceTo(b);
      const count=Math.floor(length/Math.max(run.spacing??0.48,r*14));
      if(!count) continue;
      const axis=along(a,b);
      for(let j=0;j<count;j++){
        const d=length*(j+0.5)/count;
        sleeve(a,axis,d-r*0.72,r*1.44,1.19,1.19,"dark");
        sleeve(a,axis,d-r*0.47,r*0.94,1.25,1.25,"metal",false);
      }
    }
  }
  const geo=new BufferGeometry();
  geo.setAttribute("position",new Float32BufferAttribute(positions,3));
  geo.setAttribute("normal",new Float32BufferAttribute(normals,3));
  geo.setAttribute("color",new Float32BufferAttribute(colours,3));
  geo.setIndex(indices);
  return geo;
}
