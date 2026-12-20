import { describe, it, expect } from "vitest";
import { Vector3 } from "three";
import { catalog, presets } from "../engine/catalog";
import { fleetSlots, orbitInfo, slotPosition } from "../engine/orbit";
import { OrbitalMotion } from "./orbitalMotion";

const reference = orbitInfo(600, "sso_dawn_dusk", 0, 65, catalog);
const up = new Vector3(0, 1, 0);
const turn = Math.PI * 2;

describe("ship and Earth on a circular orbit", () => {
  it.each([
    reference,
    orbitInfo(410, "inclined", 51.6, 0, catalog),
    orbitInfo(600, "inclined", 0, 0, catalog),
    orbitInfo(750, "sso_dawn_dusk", 0, 85, catalog),
  ])("matches the eclipse budget and pole at $inclination_deg degrees", orbit => {
    const m = new OrbitalMotion(orbit, 90);
    let dark = 0;
    const steps = 4000;
    for (let i = 0; i < steps; i++) {
      m.seek(i/steps);
      if (m.light < .5) dark++;
    }
    expect(dark/steps).toBeCloseTo(orbit.eclipse_fraction, 3);
    m.seek(.36);
    expect(up.clone().applyQuaternion(m.earth).x).toBeCloseTo(Math.cos(orbit.inclination_deg * Math.PI / 180), 8);
    m.seek(.5);
    expect(m.elevation).toBeLessThan(0);
    expect(m.light).toBe(orbit.eclipse_fraction > 0 ? 0 : 1);
  });

  it("uses the apparent Earth limb instead of switching lights at ground sunset", () => {
    const m = new OrbitalMotion(reference, 90);
    m.seek(.28);
    expect(m.elevation).toBeLessThan(0);
    expect(m.light).toBe(1);
    m.seek((1-reference.eclipse_fraction)/2);
    expect(m.light).toBeCloseTo(.5, 6);
    m.seek(.5);
    expect(m.light).toBe(0);
  });

  it("holds until the maps are shown, pauses on seek and scales with the period", () => {
    const m = new OrbitalMotion(reference, 90);
    m.setSpeed(90);
    m.tick(.1, true);
    expect(m.phase).toBe(0);
    m.ready = true;
    m.tick(.1, true);
    expect(m.phase).toBeCloseTo(turn * 9 / m.period, 8);
    m.seek(.75);
    const earth = m.earth.clone();
    m.tick(.1, true);
    expect(earth.equals(m.earth)).toBe(true);
    m.configure(orbitInfo(1200, "inclined", 20, 0, catalog));
    m.setSpeed(180);
    m.tick(.1, true);
    expect(m.phase).toBeCloseTo(turn * (.75 + 18 / m.period), 8);
  });

  it("keeps the end of the slider selected until playback resumes", () => {
    const m = new OrbitalMotion(reference, 90);
    m.ready = true;
    m.seek(1);
    m.tick(.1, true);
    expect(m.phase).toBe(turn);
    m.setSpeed(30);
    m.tick(.1, true);
    expect(m.phase).toBeCloseTo(turn * 3 / m.period, 8);
  });

  it("keeps the active node overhead with its velocity forward on entry to Orbit", () => {
    const sc = structuredClone(presets[0]);
    sc.fleet.planes = 3;
    sc.fleet.per_plane = 8;
    sc.fleet.phasing = 1;
    const anchor = fleetSlots(sc, catalog)[8];
    const m = new OrbitalMotion(reference, 90);
    m.seek(.41);
    const { frame, epoch, sunlight } = m.projection(anchor);
    const position = (t: number) => new Vector3(...slotPosition(anchor, t, catalog)).applyQuaternion(frame);
    expect(position(epoch).normalize().distanceTo(up)).toBeLessThan(1e-8);
    expect(position(epoch+1).z).toBeGreaterThan(7);
    expect(up.clone().applyQuaternion(frame).distanceTo(up.clone().applyQuaternion(m.sky))).toBeLessThan(1e-8);
    expect(sunlight.applyQuaternion(frame).distanceTo(m.sun)).toBeLessThan(1e-8);
  });

  it("keeps the Sun inertial as Earth rotates, including when switching clocks", () => {
    const m = new OrbitalMotion(reference, 0);
    const initialSun = m.sun.clone().applyQuaternion(m.sky.clone().invert());
    const initialEarth = m.earth.clone();
    m.seek(.4);
    expect(m.sun.clone().applyQuaternion(m.sky.clone().invert()).distanceTo(initialSun)).toBeLessThan(1e-9);
    m.seek(1);
    expect(initialEarth.angleTo(m.earth)).toBeCloseTo(m.period * turn / 86164, 6);
    const globe = m.earth.clone();
    m.tick(.1, false, 500);
    m.tick(.1, false, 560);
    m.tick(.1, true);
    expect(globe.angleTo(m.earth)).toBeCloseTo(60 * turn / 86164, 6);
  });
});
