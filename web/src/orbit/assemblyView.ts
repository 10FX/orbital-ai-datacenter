import { MAX_DRAWN, stationFromScenario } from "../assembly/fromScenario";
import { catalog } from "../engine/catalog";
import type { Scenario } from "../engine/types";

// The camera and the lazy 3D model use the same immutable design snapshot.
// The budget's equivalent cell grid can have a very different overall span.
function prepare(scenario: Scenario) {
  const built = stationFromScenario(scenario,catalog);
  const items = built.trusses.slice(0,MAX_DRAWN).map((a,i) => ({a, r:built.results[i]}));
  const pitch = built.pitch_m;
  const span = Math.max(...items.map(({r}) => {
    const core = r.com.core_x ?? r.com.x;
    const halfWidth = Math.max(...r.modules.map(m=>m.wing_len_m+4));
    return Math.max(2*core, 2*(r.length_m-core), (items.length-1)*pitch+2*halfWidth);
  }));
  return { items, pitch, span };
}

const views = new WeakMap<Scenario,ReturnType<typeof prepare>>();
export function assemblyView(scenario: Scenario) {
  let view = views.get(scenario);
  if (!view) {
    view = prepare(scenario);
    views.set(scenario,view);
  }
  return view;
}
