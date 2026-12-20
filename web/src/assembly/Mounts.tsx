import * as THREE from "three";
import { Harness } from "../components/hardware/Harness";
import { Box, Cyl, Rod, Unit } from "../components/hardware/parts";
import { WING_MAST } from "./model";
import { ADAPTER, PALLET_GAP } from "./interfaces";

const axial: [number,number,number] = [Math.PI/2,0,0];

// Local +X points from the truss towards the spacecraft. The two flanges
// meet at x=0.4. The capture hardware is shown in its locked position.
export function BerthingPort({width, cell=false}:{width:number; cell?:boolean}) {
  const radius = cell ? 0.56 : 0.76;
  return <group rotation={[0,0,-Math.PI/2]}>
    {[-1,1].map(s => <group key={s}>
      <Box k="structure" look="aluminium" size={[radius*0.18,0.16,width]} position={[s*radius*0.72,0,0]} />
      {[-1,1].map(t => <Rod key={t} k="structure" look="steel"
        a={[s*radius*0.72,0,t*width/2]} b={[s*radius*0.38,0.25,t*radius*0.65]} r={0.046}/>)}
    </group>)}
    <Cyl k="structure" look="mliSilver" r={radius*0.92} h={ADAPTER-0.09} position={[0,ADAPTER/2,0]} seg={40}/>
    {[0.09,0.345,0.455,0.62].map(y => <Cyl key={y} k="structure" look="aluminium" r={radius*1.1} h={0.082} position={[0,y,0]} seg={48}/>)}
    {/* Capture band and the inner, concentric pressure seals. */}
    <Cyl k="structure" look="blueAnodised" r={radius*1.092} h={.109} position={[0,.4,0]} seg={48}/>
    {[.785,.89].map((scale,i)=><Unit key={i} k="structure" look={i?"steel":"graphite"}
      geoKey="adapterSeal" make={()=>new THREE.TorusGeometry(1,.018,6,48).rotateX(Math.PI/2)}
      scale={[radius*scale,radius*scale,radius*scale]} position={[0,ADAPTER+.012,0]}/>)}
    <Cyl k="structure" look="darkMetal" r={radius} h={0.034} position={[0,0.4,0]} seg={48}/>
    {Array.from({length:16},(_,i) => <group key={i} rotation={[0,i*Math.PI/8,0]}>
      <Cyl k="structure" look="steel" r={0.024} h={0.26} position={[0,0.4,radius*1.035]} seg={6}/>
      {i%4 === 0 && <>
        <Box k="structure" look="anodised" size={[0.19,0.33,0.13]} position={[0,0.4,radius*1.12]}/>
        <Box k="structure" look="whitePaint" size={[0.1,0.17,0.06]} position={[0,0.4,radius*1.225]}/>
        <Cyl k="structure" look="steel" r={0.035} h={0.23} position={[0,0.47,radius*1.14]} rotation={[0,0,Math.PI/2]}/>
      </>}
    </group>)}
    <Cyl k="structure" look="aluminium" r={radius*1.29} r2={radius} h={0.15} position={[0,ADAPTER-0.075,0]} seg={48}/>
    <Cyl k="structure" look="darkMetal" r={radius*0.84} h={0.018} position={[0,ADAPTER+0.006,0]} seg={48}/>
    <Cyl k="structure" look="whitePaint" r={radius*0.75} h={0.016} position={[0,ADAPTER+0.02,0]} seg={48}/>
    <Box k="structure" look="anodised" size={[radius*0.92,0.03,0.075]} position={[0,ADAPTER+0.04,0]}/>
    {Array.from({length:12},(_,i) => <group key={i} rotation={[0,i*Math.PI/6,0]}>
      <Box k="structure" look={i%3===0?"blueAnodised":"anodised"} size={[.078,.024,.062]}
        position={[0,ADAPTER+.011,radius*.987]}/>
      <Box k="structure" look={i%3===0?"gold":"steel"} size={[.039,.014,.042]}
        position={[0,ADAPTER+.026,radius*.987]}/>
      <Cyl k="structure" look="steel" r={0.03} h={0.018} position={[0,ADAPTER+0.006,radius*1.08]} seg={6}/>
    </group>)}
  </group>;
}

// A mast attaches to both chords of the Z face. Brace ends meet the rotary
// joint sleeve. Supply and return use separate couplings behind the joint.
export function WingMount({width, solar, length=WING_MAST}:{width:number; solar:boolean; length?:number}) {
  const end = length - (solar ? 0.17 : 0);
  return <group>
    <Box k="structure" look="aluminium" size={[width,0.26,0.16]}/>
    <Cyl k="structure" look="carbon" r={0.17} h={end} position={[0,0,end/2]} rotation={axial}/>
    {[0.12,end-0.08].map(z => <Cyl key={z} k="structure" look="aluminium" r={0.25} h={0.16} position={[0,0,z]} rotation={axial}/>)}
    {[-1,1].map(s => <group key={s}>
      <Rod k="structure" look="steel" a={[s*width/2,0,0]} b={[s*0.14,0,end-0.08]} r={0.055}/>
      <Box k="structure" look="satin" size={[.18,.32,.19]} position={[s*(width/2-.06),0,.021]}/>
      <Cyl k="structure" look="graphite" r={.063} h={.344} position={[s*(width/2-.06),0,.056]}/>
      <Cyl k="structure" look="satin" r={.038} h={.36} seg={6} position={[s*(width/2-.06),0,.056]}/>
      <Box k="structure" look="anodised" size={[.106,.18,.13]} position={[s*.231,0,end-.089]}/>
      <Cyl k="structure" look="gold" r={.041} h={.19} position={[s*.231,0,end-.089]}/>
      <Cyl k="structure" look="steel" r={.037} h={.052} rotation={axial} position={[0,s*.2,end-.175]}/>
    </group>)}
    <Harness k={solar?"solar":"thermal_loop"} runs={[-1,1].map(s=>({
      service:solar?(s>0?"power":"return"):(s>0?"hot":"supply"),radius:solar?0.022:0.03,
      start:"sleeve",end:"plug",points:[[0,s*0.2,0],[0,s*0.2,end-0.16]],
    }))}/>
  </group>;
}

export function PalletRails({length,width,depth}:{length:number;width:number;depth:number}) {
  const count=Math.max(2,Math.ceil(length/1.6));
  return <group>
    {Array.from({length:count-1},(_,i)=>
      <group key={i} position={[depth/2,(i+1)*length/count-length/2,0]}>
        {[-1,1].map(s=><Box key={s} k="structure" look="aluminium" size={[depth+0.04,0.06,0.065]} position={[0,0,s*width*0.48]}/>)}
      </group>)}
    {[-1,1].map(s => <group key={s}>
      <Rod k="structure" look="gold" a={[depth*0.7,-length/2+0.18,s*(width*0.48+0.14)]}
        b={[depth*0.7,length/2-0.18,s*(width*0.48+0.14)]} r={0.024}/>
      {Array.from({length:count+1},(_,j)=><Box key={j} k="structure" look="steel" size={[0.07,0.08,0.16]}
        position={[depth*0.7,(j/count-0.5)*(length-0.36),s*(width*0.48+0.07)]}/>)}
      <Box k="structure" look="aluminium" size={[PALLET_GAP+0.12,length,0.16]}
        position={[-PALLET_GAP/2,0,s*(width/2-0.04)]}/>
      <Box k="structure" look="anodised" size={[.106,length-.06,.082]} position={[depth*.58,0,s*(width*.49)]}/>
      <Box k="structure" look="steel" size={[depth,0.12,width]} position={[depth/2,s*(length/2-0.04),0]}/>
      <Box k="structure" look="aluminium" size={[0.09,length,0.08]} position={[depth,0,s*(width*0.48-0.045)]}/>
    </group>)}
  </group>;
}
