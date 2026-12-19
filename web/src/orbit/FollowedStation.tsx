import { StationHardware } from "../assembly/Station3D";
import type { Scenario } from "../engine/types";
import { assemblyView } from "./assemblyView";

// Imported only when following a multi-launch design.
export default function FollowedStation({scenario}: {scenario:Scenario}) {
  const {items,pitch} = assemblyView(scenario);
  return <StationHardware items={items} pitch={pitch}/>;
}
