import { expect, test } from "vitest";
import { engineRails, terminalRails, tankCradle, axialBay } from "./mounting";
import { RACK, tankSet } from "./dims";
import { catalog } from "../../engine/catalog";

test.each([0,1,2,5,8,16])("%i Hall units clear the central mast and each other's mounting pads", count => {
  for (const hy of [0.85,1.568]) {
    const engines = engineRails(count,0.86,hy);
    expect(engines).toHaveLength(count);
    engines.forEach(({x,y},i) => {
      expect(Math.abs(x)-0.25).toBeGreaterThan(0.27);
      expect(Math.abs(y)+0.2).toBeLessThan(hy);
      for(const e of engines.slice(0,i)) expect(Math.hypot(x-e.x,y-e.y)).toBeGreaterThan(0.5);
    });
  }
});

test.each(catalog.isl_terminals)("$id terminals stay clear of both the mast and neighbouring terminals", model => {
  const width = model.dims_m?.[0] ?? 0.31;
  const rails = terminalRails(24,width,1.309);
  rails.forEach(({x,side},i) => {
    expect(Math.abs(x)-width/2).toBeGreaterThan(0.29);
    for(const seat of rails.slice(0,i)) if(side===seat.side) expect(Math.abs(x-seat.x)).toBeGreaterThan(width+0.1);
  });
});

test("even and odd tank rows leave room for valves, saddles and the radiator joint", () => {
  for (const litres of [5,400,2000,3100,8200]) {
    const {n,d,l} = tankSet(litres);
    const {seats,half} = tankCradle(n,l,d,0.86,1.309);
    seats.forEach(({x,z},i) => {
      expect(Math.abs(z)-d/2).toBeGreaterThan(0.3);
      expect(Math.abs(x)+l/2+0.1).toBeLessThan(half);
      for(const seat of seats.slice(0,i)) if(seat.z===z) expect(Math.abs(x-seat.x)).toBeGreaterThan(l+0.20);
    });
  }
});

test.each([1,5,8,16,27])("%i longitudinal racks fit the narrow launcher's cylindrical shell", n => {
  const bay = axialBay(2.07,n,RACK.w,RACK.d,RACK.h)!;
  expect(bay.slots).toHaveLength(n);
  bay.slots.forEach(({x,z,deck},i) => {
    expect(Math.hypot(Math.abs(x)+RACK.w/2,Math.abs(z)+RACK.d/2)).toBeLessThan(2.07-0.15);
    for (const q of bay.slots.slice(0,i)) {
      if (q.deck===deck && q.z===z) expect(Math.abs(x-q.x)).toBeGreaterThan(RACK.w+0.05);
    }
  });
});
