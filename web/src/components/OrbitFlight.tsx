import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Vector3 } from "three";

export interface OrbitFlight {
  departure: number;
  arrival: number | null;
}

export const ARRIVAL_MS = 1550;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
type Controls = { target: Vector3; update: () => void };

/** Leave from the actual camera, including the visitor's pan and zoom. */
export function PullBack({ flight, size }: { flight: OrbitFlight; size: number }) {
  const start = useRef<{ offset: Vector3; target: Vector3 } | null>(null);
  useFrame(({ camera, controls }) => {
    const ctl = controls as unknown as Controls | null;
    if (!ctl) return;
    if (!start.current) start.current = { offset: camera.position.clone().sub(ctl.target), target: ctl.target.clone() };
    const { offset, target } = start.current;
    const t = smooth(clamp((performance.now() - flight.departure) / 1130));
    const radius = Math.max(offset.length(), 0.01);
    const dist = radius * Math.pow(1 + 20 * size / radius, t);
    ctl.target.copy(target).multiplyScalar(1 - t);
    camera.position.copy(offset).normalize();
    camera.position.y += (0.44 - camera.position.y) * t;
    camera.position.setLength(dist).add(ctl.target);
    ctl.update();
  });
  return null;
}

/** Start at the limb, then tilt towards the centre while moving out to the globe. */
export function RevealGlobe({ flight, to, altitude }: { flight: OrbitFlight; to: Vector3; altitude: number }) {
  // Start on the day side, facing along the tangent from the station altitude.
  const path = useMemo(() => {
    const height = 1 + altitude;
    const tilt = 0.77;
    const azimuth = Math.atan2(to.x, to.z);
    const polar = Math.atan2(Math.hypot(to.x, to.z), to.y);
    const dip = Math.acos(1 / height);
    const target = new Vector3().setFromSphericalCoords(height, tilt, azimuth)
      .add(new Vector3().setFromSphericalCoords(1, tilt - Math.PI / 2 - dip, azimuth));
    return { height, tilt, azimuth, polar, target };
  }, [altitude, to]);
  useFrame(({ camera, controls }) => {
    const ctl = controls as unknown as Controls | null;
    if (!ctl) return;
    const t = flight.arrival === null ? 0 : smooth(clamp((performance.now() - flight.arrival) / ARRIVAL_MS));
    const { height, tilt, azimuth, polar, target } = path;
    camera.position.setFromSphericalCoords(height + (to.length() - height) * t ** 1.6, tilt + (polar - tilt) * t, azimuth);
    ctl.target.copy(target).multiplyScalar(1 - t);
    ctl.update();
  });
  return null;
}
