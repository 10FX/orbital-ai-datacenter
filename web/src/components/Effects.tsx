// Post-processing shared by both 3D views: bloom (sun, laser links, lit nodes),
// filmic tone mapping and a light vignette. Dropped when the frame rate sags.
import { PerformanceMonitor } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useState } from "react";
import { isMobile } from "./earth";

export default function Effects({ bloom = 1, threshold = 0.85 }: { bloom?: number; threshold?: number }) {
  const [on, setOn] = useState(true);
  const setDpr = useThree((s) => s.setDpr);
  const mobile = isMobile();
  return (
    <>
      <PerformanceMonitor
        flipflops={2}
        onDecline={() => {
          setDpr(1);
          setOn(false);
        }}
      />
      {on ? (
        mobile ? (
          <EffectComposer multisampling={0} enableNormalPass={false}>
            <Bloom mipmapBlur intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.25} radius={0.75} levels={5} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <Vignette offset={0.25} darkness={0.55} />
          </EffectComposer>
        ) : (
          <EffectComposer multisampling={0} enableNormalPass={false}>
            <Bloom mipmapBlur intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.25} radius={0.75} levels={7} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <Vignette offset={0.25} darkness={0.55} />
            <SMAA />
          </EffectComposer>
        )
      ) : null}
    </>
  );
}
