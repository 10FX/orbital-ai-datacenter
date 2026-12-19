import { useEffect, useMemo } from "react";
import { useGraphics } from "../graphics";
import { useMat } from "./kit";
import { harnessGeometry, type Run } from "./cableGeometry";

export function Harness({ k, runs }: { k:string; runs:Run[] }) {
  const material = useMat(k,"loom");
  const { level } = useGraphics();
  const fine = level==="high" || level==="ultra";
  const geometry = useMemo(() => harnessGeometry(runs,fine), [runs,fine]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return runs.length ? <mesh name="Faisceau" geometry={geometry} material={material}/> : null;
}
