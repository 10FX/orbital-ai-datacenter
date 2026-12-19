import { Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { presets } from "../../engine/catalog";
import { rackRows, RACK, U } from "./dims";
import { docking, travel } from "./motion";
import { aimAngles, angleDelta, point, servo, type Terminal } from "./pointing";
import { bearings } from "./sightlines";

describe("rack mechanical layout", () => {
  it("keeps the NVL72 compute, fabric and power rows on the 1U grid", () => {
    const { rows, H, pitch } = rackRows(72, 72);
    expect(H).toBe(RACK.h);
    expect(pitch).toBe(U);
    expect(rows.filter(r => r.kind === "compute")).toHaveLength(18);
    expect(rows.filter(r => r.kind === "switch")).toHaveLength(9);
    expect(rows.filter(r => r.kind === "power")).toHaveLength(8);
  });
  it("reserves exactly one service drawer and stays inside a partial enclosure", () => {
    for (const n of [1, 4, 17, 36, 71, 72]) {
      const { rows, H, pitch } = rackRows(n, 72);
      expect(rows.filter(r => r.drawer).map(r => r.kind)).toEqual(["compute"]);
      expect(rows.filter(r => r.kind === "compute")).toHaveLength(Math.ceil(n / 4));
      rows.forEach((r, i) => {
        expect(r.y).toBeGreaterThan(pitch / 2);
        expect(r.y).toBeLessThan(H - pitch / 2);
        if (i) expect(r.y - rows[i - 1].y).toBeCloseTo(pitch);
      });
    }
  });
});

describe("optical mount", () => {
  it("does not lock before the moving aperture faces its neighbour", () => {
    const t: Terminal = { base:new Group(), yaw:new Group(), tilt:new Group(),
      aperture:new Group(), azRate:0, elRate:0 };
    t.base.add(t.yaw);
    t.yaw.add(t.tilt);
    t.tilt.add(t.aperture);
    t.aperture.position.z = 0.25;
    const target = new Vector3(1, 0.2, 1).normalize();
    const { yaw, pitch, reachable } = aimAngles(target);
    expect(reachable).toBe(true);
    expect(point(t, yaw, pitch, 1/60, false).locked).toBe(false);
    for (let i=0; i<240; i++) point(t, yaw, pitch, 1/60, false);
    expect(point(t, yaw, pitch, 1/60, false).locked).toBe(true);
    expect(t.aperture.getWorldDirection(new Vector3()).angleTo(target)).toBeLessThan(1e-5);
    expect(t.aperture.getWorldPosition(new Vector3()).length()).toBeCloseTo(0.25);
    expect(aimAngles(new Vector3(0, -1, 0)).reachable).toBe(false);
    expect(point(t, 0, -Math.PI/2, 1/60, true).locked).toBe(false);
  });
  it("takes the short path through the azimuth seam and limits angular velocity", () => {
    expect(angleDelta(-Math.PI+0.03, Math.PI-0.01)).toBeCloseTo(0.04);
    let rate=0;
    for (let i=0; i<50; i++) {
      const s=servo(2,rate,0.02);
      expect(s.step).toBeLessThanOrEqual(0.85*0.02);
      expect(s.rate-rate).toBeLessThanOrEqual(2.4*0.02+1e-9);
      rate=s.rate;
    }
  });
  it("updates the bearing of an adjacent plane while keeping in-plane links aligned", () => {
    const sc=structuredClone(presets[0]);
    sc.fleet={...sc.fleet,layout:"walker",planes:4,per_plane:23,phasing:1};
    const sample=bearings(sc);
    const start=sample(0), after=sample(400);
    const angles=start.map(a=>a.dir.angleTo(after.find(b=>a.index===b.index)!.dir));
    expect(angles).toHaveLength(4);
    expect(Math.max(...angles)).toBeGreaterThan(0.01);
    expect(angles.filter(a=>a<1e-5)).toHaveLength(2);
  });
});

describe("assembly travel", () => {
  it("starts and finishes at rest without overshoot", () => {
    expect(travel(0,0.2,0.8)).toBe(1);
    expect(travel(0.5,0.2,0.8)).toBeCloseTo(0.5);
    expect(travel(1,0.2,0.8)).toBe(0);
    for (let i=1;i<=100;i++) {
      expect(travel(i/100,0.2,0.8)).toBeLessThanOrEqual(travel((i-1)/100,0.2,0.8));
    }
    expect(travel(0.799,0.2,0.8)).toBeLessThan(1e-6);
  });
  it("approaches from the assigned side and seats every module before connecting lines", () => {
    const a=docking(0,20,-1,8), b=docking(19,20,1,8);
    expect(a.offset[0]).toBeLessThan(0);
    expect(b.offset[0]).toBe(-a.offset[0]);
    expect(a.end).toBeLessThan(b.start);
    expect(b.end).toBeLessThan(0.92);
    expect(docking(0,1,1,8).start).toBe(a.start);
  });
});
