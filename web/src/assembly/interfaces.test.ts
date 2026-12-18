import { expect, test } from "vitest";
import { catalog } from "../engine/catalog";
import { evaluateAssembly } from "./model";
import { ASSEMBLY_PRESETS } from "./presets";
import { palletLayout, serviceLayout, wingStation } from "./interfaces";

for (const beam of catalog.assembly.trusses) {
  test.each(ASSEMBLY_PRESETS)(beam.id+" · $id · utility runs and mounting clearances", preset => {
    const design = {...preset.make(), truss:beam.id};
    const result = evaluateAssembly(design,catalog);
    const { pitch,segments } = serviceLayout(result,beam.width_m);
    for(const [i,s] of segments.entries()) {
      expect(s.x0).toBe(result.modules[i].x_m);
      expect(s.x1).toBe(result.modules[i+1].x_m);
      expect(pitch-2*s.pipe).toBeGreaterThan(0.06);
      expect(s.cable).toBeGreaterThan(0);
    }
    for(const m of result.modules) {
      for(let j=0; j<m.wing_pairs; j++) {
        const station = wingStation(j,m.wing_pairs,m.wing_width_m);
        const outer = Math.abs(station)+m.wing_width_m/2+0.27;
        expect(outer).toBeLessThan(m.footprint_m/2);
        if (j>0) expect(station-wingStation(j-1,m.wing_pairs,m.wing_width_m)).toBeGreaterThan(m.wing_width_m+0.54);
      }
      if(m.kind!=="power") continue;
      const bays = palletLayout(m.body_len_m,beam.width_m,m.packed_m3);
      // The measured ORU spans -0.30 to +0.32 about its local Y origin.
      for(let i=0;i<bays.count;i++) {
        expect(bays.y(i)-0.30).toBeGreaterThan(-m.body_len_m/2);
        expect(bays.y(i)+0.32).toBeLessThan(m.body_len_m/2-0.94);
        if(i>=bays.cols) expect(bays.y(i)-bays.y(i-bays.cols)).toBeGreaterThan(0.62);
      }
    }
  });
}
