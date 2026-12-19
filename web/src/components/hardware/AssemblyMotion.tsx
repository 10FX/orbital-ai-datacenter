import { useFrame } from "@react-three/fiber";
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { Group } from "three";
import { tr } from "../../i18n/tr";
import { refreshMotion } from "./batch";
import { duration, travel, type Stage } from "./motion";

type Timeline={phase:number; running:boolean; finish:()=>void; indicator:HTMLSpanElement|null};
export const Playback=createContext<Timeline|null>(null);
const InsideStage=createContext(false);
export function useAssemblyPlayback(){
  const [playing,setPlaying]=useState(false);
  const timeline=useMemo<Timeline>(()=>({phase:1,running:false,indicator:null,
    finish(){this.phase=1; this.running=false; setPlaying(false);}}),[]);
  const label=playing?tr("Finish","Terminer"):tr("Assemble","Montage");
  const button=<button className="btn btn-ghost btn-sm" style={{position:"relative",overflow:"hidden"}}
    title={tr("Play the assembly sequence","Voir les étapes du montage")}
    onClick={()=>{
      if(playing) timeline.finish();
      else {timeline.phase=0; timeline.running=true; setPlaying(true);}
    }}>
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
      <path d={playing?"M2 2H10V10H2Z":"M2 1L11 6L2 11Z"}/>
    </svg>
    {label}
    {playing && <span ref={el=>{timeline.indicator=el;}} style={{position:"absolute",bottom:0,left:0,width:"100%",height:2,
      background:"currentColor",transformOrigin:"0 50%",transform:"scaleX(0)"}}/>}
  </button>;
  return {timeline,button};
}

export function PlaybackRoot({timeline,children}:{timeline:Timeline;children:ReactNode}){
  useFrame(({gl},dt)=>{
    if(!timeline.running) return;
    timeline.phase=Math.min(1,timeline.phase+Math.min(0.15,dt)/duration);
    if(timeline.indicator) timeline.indicator.style.transform="scaleX("+timeline.phase+")";
    if(timeline.phase>=1){timeline.finish();gl.shadowMap.needsUpdate=true;}
  },-4);
  return <Playback.Provider value={timeline}>{children}</Playback.Provider>;
}

// One rigid body per operation. When installed as a station module a complete
// satellite moves with its adapter instead of replaying every internal step.
export function Install({children,...stage}:Stage & {children:ReactNode}){
  return useContext(InsideStage)?<>{children}</>:<Mount stage={stage}>{children}</Mount>;
}
function Mount({stage,children}:{stage:Stage;children:ReactNode}){
  const ref=useRef<Group>(null!), timeline=useContext(Playback);
  const reduced=useMemo(()=>typeof matchMedia!=="undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches,[]);
  const auto=useRef(stage.attached && timeline && !reduced?0:1);
  useFrame((_,dt)=>{
    if(!timeline) return;
    const node=ref.current,p=timeline.phase;
    if(p<1) auto.current=1;
    const entering=auto.current<1;
    if(entering) auto.current=Math.min(1,auto.current+Math.min(dt,0.12)/1.1);
    const progress=entering?auto.current:p;
    const before=progress<stage.start;
    const left=entering?travel(progress,0,1):reduced?0:travel(progress,stage.start,stage.end);
    const show=!!stage.attached || !before;
    const [x,y,z]=stage.offset;
    if(node.visible===show && node.position.x===x*left && node.position.y===y*left && node.position.z===z*left) return;
    node.visible=show;
    node.position.set(x*left,y*left,z*left);
    refreshMotion(node);
  },-3);
  return <group name="assembly-step" ref={ref} userData={{stage}}>
    <InsideStage.Provider value={true}>{children}</InsideStage.Provider>
  </group>;
}
