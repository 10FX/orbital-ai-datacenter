import { RACK, rackBay, rackHeight } from "../components/hardware/dims";
import { axialBay } from "../components/hardware/mounting";
import { stationFromScenario } from "./fromScenario";
import { expect, test } from "vitest";
import { catalog, presets } from "../engine/catalog";
import { evaluateAssembly } from "./model";
import { ASSEMBLY_PRESETS } from "./presets";
import { crossBays, gyroLayout, installationOrder, palletLayout, serviceLayout, wingStation } from "./interfaces";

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

test.each(ASSEMBLY_PRESETS)("$id installs its core first and all modules exactly once", preset => {
  const r = evaluateAssembly(preset.make(),catalog);
  const order = installationOrder(r);
  expect(new Set(order).size).toBe(r.modules.length);
  expect(r.modules[order[0]].kind).toBe("core");
  const distance = order.map(i=>Math.abs(r.modules[i].x_m-r.com.core_x!));
  expect(distance).toEqual([...distance].sort((a,b)=>a-b));
});

test.each([1,2,4,8,12])("cross members stop at all %i primary beam faces", n => {
  const pitch = 75.3;
  for (const beam of catalog.assembly.trusses) {
    const w = beam.width_m;
    const bays = crossBays(n,pitch,w);
    expect(bays).toHaveLength(n-1);
    bays.forEach(({length,shoe,z},i) => {
      const centre = (i-(n-1)/2)*pitch;
      expect(z-length/2-shoe).toBeCloseTo(centre+w/2);
      expect(z+length/2+shoe).toBeCloseTo(centre+pitch-w/2);
    });
  }
});

test.each([0,2,4,6,8])("%i CMGs clear the pressure vessel, service band and end caps", n => {
  const decks = gyroLayout(2.07,3,n);
  expect(decks.flatMap(d=>d.seats)).toHaveLength(n);
  for (const {y,seats,half} of decks) {
    expect(y-0.06).toBeGreaterThan(-1.5);
    expect(y+1.43).toBeLessThan(1.5);
    expect(half*Math.SQRT2).toBeLessThan(2.07-0.05);
    for (const [x,z] of seats) expect(Math.max(Math.abs(x),Math.abs(z))+0.625).toBeLessThan(half);
  }
});

test.each([1600,4000,8000])("rack and gyro decks fit every truss at %i GPUs", n => {
  const sc = structuredClone(presets.find(p=>p.id==="ref_100kw")!);
  sc.satellite.gpu_count = n;
  const built = stationFromScenario(sc,catalog);
  for (const result of new Set(built.results)) {
    for (const m of result.modules) {
      const r = m.body_radius_m, len = m.body_len_m;
      if (m.kind==="core") {
        const unit = catalog.adcs.find(a=>a.id==="cmg_large")!;
        const count = Math.round(m.cmg_nms/unit.momentum_nms);
        expect(gyroLayout(r,len,count).flatMap(d=>d.seats)).toHaveLength(count);
      }
      if (m.kind!=="compute") continue;
      const per = catalog.gpus.find(g=>g.id===sc.satellite.gpu)!.gpus_per_rack;
      const count = Math.ceil(m.gpus/per);
      const h = rackHeight(Math.min(m.gpus,per),per);
      if (rackBay(r,count,h).chord>=RACK.w+0.05) continue;
      const bay = axialBay(r,count,RACK.w,RACK.d,h)!;
      expect(bay.length).toBeLessThanOrEqual(len);
      expect(bay.slots).toHaveLength(count);
    }
  }
});
