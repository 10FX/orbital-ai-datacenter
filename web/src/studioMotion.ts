import * as T from "three";
import { OPTICAL } from "./components/hardware/dims";
import { travel, type Stage } from "./components/hardware/motion";

// The workshop flattens the production hierarchy for inspection and export.
// Retain the rigid travel vector in the flattened model frame, without
// attaching authoring metadata to the exported meshes.
const motions=new WeakMap<T.Mesh,Stage>();
export function captureStep(o:T.Mesh,mesh:T.Mesh){
  for(let parent=o.parent;parent;parent=parent.parent){
    const stage=parent.userData.stage as Stage|undefined;
    if(!stage) continue;
    const offset=new T.Vector3(...stage.offset);
    if(parent.parent) offset.applyMatrix3(new T.Matrix3().setFromMatrix4(parent.parent.matrixWorld));
    motions.set(mesh,{...stage,offset:offset.toArray()});
    return;
  }
}

export function previewMotions(meshes:T.Mesh[],part:string){
  const tracks:((t:number)=>void)[]=[];
  // The workshop is manually driven. Scrubbing always shows the requested pose.
  for(const mesh of meshes){
    const stage=motions.get(mesh);
    const origin=mesh.position.clone();
    if(stage){
      const offset=new T.Vector3(...stage.offset);
      const [start,end]=part==="rack"?[0,1]:[stage.start,stage.end];
      tracks.push(p=>{
        mesh.visible=!!stage.attached || p>=start;
        mesh.position.copy(origin).addScaledVector(offset,travel(p,start,end));
      });
    }
    const joint=mesh.userData.drive;
    if(part==="laser" && joint){
      // Meshopt stores a non-zero translation even on a welded mesh. Rotate
      // its original position and orientation around the real bearing axis.
      const pivot=new T.Vector3(0,OPTICAL.pivot,0);
      // The loader may keep a shared dequantization transform above the
      // meshes. Convert from the authored metre frame before framing the model.
      const basis=new T.Quaternion();
      if(mesh.parent){
        mesh.parent.worldToLocal(pivot);
        mesh.parent.getWorldQuaternion(basis);
      }
      const inverse=basis.clone().invert();
      const rotation=mesh.quaternion.clone();
      const q=new T.Quaternion(), euler=new T.Euler(0,0,0,"YXZ");
      tracks.push(p=>{
        const yaw=0.74*Math.sin(2*Math.PI*p)**3;
        const elevation=joint==="elevation"?0.34*Math.sin(Math.PI*p)**2*(-Math.cos(2*Math.PI*p)+0.58*Math.sin(2*Math.PI*p)):0;
        euler.set(-elevation,yaw,0,"YXZ");
        q.setFromEuler(euler).premultiply(inverse).multiply(basis);
        mesh.position.copy(origin).sub(pivot).applyQuaternion(q).add(pivot);
        mesh.quaternion.copy(q).multiply(rotation);
      });
    }
  }
  return tracks;
}
