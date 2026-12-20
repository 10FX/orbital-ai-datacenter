import { createContext } from "react";
import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { catalog } from "../engine/catalog";
import { slotPosition, type OrbitInfo, type OrbitalSlot } from "../engine/orbit";
import { earthAttitude } from "./skyGeometry";

const TAU = 2 * Math.PI;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
const R = catalog.physics.earth_radius_km;

// Circular orbit in the ship frame. +X is angular momentum, +Y zenith,
// +Z velocity. Match the engine's worst-case solar beta for this plane.
export class OrbitalMotion {
  orbit: OrbitInfo;
  speed: number;
  phase = 0;
  ready = false;
  readonly sun = new Vector3();
  readonly sky = new Quaternion();
  readonly earth = new Quaternion();
  readonly radial = new Vector3();
  light = 1;
  elevation = 1;
  clearance = 1;
  private readonly origin = new Quaternion();
  private beta = 0;
  private startingU = 0;
  private sidereal = 0;
  private warmup = 0;
  private previous: number | null = null;

  constructor(orbit: OrbitInfo, speed: number) {
    this.orbit = orbit;
    this.speed = speed;
    this.configure(orbit);
  }

  configure(orbit: OrbitInfo) {
    this.orbit = orbit;
    this.beta = MathUtils.degToRad(orbit.beta_worst_deg);
    const i = MathUtils.degToRad(orbit.inclination_deg);
    // Start near the Mediterranean on a descending pass if the orbit can
    // reach that latitude. For equatorial flights the track stays equatorial.
    const sinLat = Math.min(.5, .65 * Math.sin(i));
    const lat = Math.asin(sinLat);
    const heading = Math.asin(MathUtils.clamp(-Math.cos(i) / Math.cos(lat), -1, 1));
    this.startingU = Math.PI - Math.asin(Math.sin(i) > 1e-8 ? sinLat / Math.sin(i) : 0);
    this.origin.copy(earthAttitude(MathUtils.radToDeg(lat), 16, MathUtils.radToDeg(heading)));
    this.update();
  }

  get period() { return this.orbit.period_min * 60; }
  // Match the time origin of the optical links and the fleet to this pass.
  epoch(slot: OrbitalSlot) {
    const rate = Math.sqrt(catalog.physics.mu_km3_s2 / slot.radiusKm ** 3);
    return (this.startingU + this.phase - MathUtils.degToRad(slot.u0Deg)) / rate;
  }

  // Freeze the orbital frame at the start of the zoom-out. The globe
  // then propagates every node in this same inertial reference frame.
  projection(slot?: OrbitalSlot) {
    const frame = new Quaternion();
    const epoch = slot ? this.epoch(slot) : 0;
    if (slot) {
      const y = new Vector3(...slotPosition(slot, epoch, catalog)).normalize();
      const x = y.clone().cross(new Vector3(...slotPosition(slot, epoch + 1, catalog))).normalize();
      frame.setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y))).invert();
    }
    const sunlight = this.sun.clone().applyQuaternion(frame.clone().invert());
    return { frame, epoch, sunlight };
  }

  setSpeed(speed: number) {
    this.speed = speed;
    this.warmup = 6;
  }

  seek(fraction: number) {
    const next = TAU * fraction;
    this.sidereal += (next - this.phase) * this.period / TAU;
    this.phase = next;
    this.setSpeed(0);
    this.update();
  }

  tick(dt: number, builder: boolean, globeTime?: number) {
    let seconds = 0;
    if (globeTime !== undefined) {
      // The globe has its own mission clock. At this scale the plane is
      // inertial and the Earth only spins around its geographical poles.
      if (this.previous !== null) seconds = globeTime - this.previous;
    } else if (builder && this.ready && this.speed > 0) {
      const elapsed = MathUtils.clamp(dt, 0, .15);
      this.warmup += elapsed;
      seconds = elapsed * this.speed * MathUtils.smootherstep(this.warmup, 1, 6);
      this.phase = (this.phase + seconds * TAU / this.period) % TAU;
    }
    this.previous = globeTime ?? null;
    this.sidereal += seconds;
    this.update();
  }

  private update() {
    this.sky.setFromAxisAngle(X, -this.phase).multiply(this.origin);
    this.earth.setFromAxisAngle(Y, this.sidereal * TAU / 86164).premultiply(this.sky);
    this.sun.set(Math.sin(this.beta), Math.cos(this.beta) * Math.cos(this.phase),
      -Math.cos(this.beta) * Math.sin(this.phase));
    this.illuminate(Y, this.orbit.radius_km);
    if (!this.orbit.eclipse_fraction) this.light = 1;
  }

  illuminate(zenith: Vector3, radiusKm: number) {
    this.elevation = Math.asin(MathUtils.clamp(zenith.dot(this.sun), -1, 1));
    const horizon = -Math.acos(MathUtils.clamp(R / radiusKm, 0, 1));
    this.clearance = this.elevation - horizon;
    // The solar disc subtends about half a degree. Compress the penumbra
    // smoothly, retaining full light on orbits that never enter shadow.
    this.light = MathUtils.smoothstep(this.clearance, -.00465, .00465);
  }
}

export const MotionContext = createContext<OrbitalMotion | null>(null);
