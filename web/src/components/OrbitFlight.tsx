import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { createContext, Suspense, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import { catalog } from "../engine/catalog";
import OrbitalSky from "./OrbitalSky";
import { MotionContext, OrbitalMotion } from "./orbitalMotion";
import type { OrbitInfo } from "../engine/orbit";
import { EarthBelow, Lights } from "./hardware/scene";
import { NAV_BUTTONS } from "./KeyFly";
import Effects from "./Effects";
import { assemblyView } from "../orbit/assemblyView";
import ConstellationGlobe, { type OrbitScene } from "../orbit/ConstellationGlobe";

export const RADIUS = catalog.physics.earth_radius_km * 1000;
type XYZ = [number, number, number];
type Ship = {
  size: number; reset: number; dir: XYZ; distance?: number; target?: XYZ;
  spin: boolean; onStart: () => void; children: ReactNode;
};
type Ports = {
  ship: (value: Ship | null) => void; orbit: (value: OrbitScene | null) => void;
  hud: HTMLDivElement | null;
};
const PortsContext = createContext<Ports | null>(null);

// The two DOM panels supply layers to one renderer. Only the stage re-renders
// when a layer changes. No second WebGL context, composer or Earth upload.
export function ShipLayer(props: Ship) {
  const send = useContext(PortsContext)!.ship;
  useLayoutEffect(() => { send(props); return () => send(null); }, [send, props]);
  return null;
}
export function OrbitLayer(props: OrbitScene & { children: ReactNode }) {
  const { orbit, hud } = useContext(PortsContext)!;
  const { groups, looks, results, clock, focus } = props;
  useLayoutEffect(() => {
    orbit({ groups, looks, results, clock, focus });
    return () => orbit(null);
  }, [orbit, groups, looks, results, clock, focus]);
  return hud ? createPortal(props.children, hud) : null;
}

type StageProps = {
  globe: boolean; switching: boolean; onArrive: () => void; orbitInfo: OrbitInfo;
};
export function FlightStage({ children, orbitPage, ...props }: StageProps & { children: ReactNode; orbitPage?: ReactNode }) {
  const [ship, setShip] = useState<Ship | null>(null);
  const [orbit, setOrbit] = useState<OrbitScene | null>(null);
  const previous = useRef<OrbitScene | null>(null);
  useLayoutEffect(() => {
    if (orbit || !props.switching) previous.current = orbit;
  }, [orbit, props.switching]);
  const stage = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useLayoutEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);
  const [hud, setHud] = useState<HTMLDivElement | null>(null);
  const ports = useMemo(() => ({ ship: setShip, orbit: setOrbit, hud }), [hud]);
  const [motion] = useState(() => new OrbitalMotion(props.orbitInfo,
    matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 90));
  const activeOrbit = (props.globe && orbit?.results[0]?.sat.orbit) || props.orbitInfo;
  useLayoutEffect(() => motion.configure(activeOrbit), [motion, activeOrbit]);
  const centre = useMemo(() => new THREE.Vector3(0, -props.orbitInfo.radius_km * 1000, 0), [props.orbitInfo.radius_km]);
  const tracked = useRef(new THREE.Vector3());
  return (
    <MotionContext.Provider value={motion}>
      <PortsContext.Provider value={ports}>
        <div ref={stage} className={`lab-stage ${props.globe ? "orbit-stage" : "station-stage"}`}>
          <Canvas frameloop={visible || props.switching ? "always" : "never"} camera={{ fov: 43, near: 0.01, far: 140 * RADIUS, position: [40, 25, 40] }}
            shadows gl={{ antialias: false, powerPreference: "high-performance", logarithmicDepthBuffer: true }} style={{ background: "#000" }}>
            <MotionContext.Provider value={motion}>
              <PassClock motion={motion} active={!!ship && !props.globe && !props.switching}
                orbit={props.globe && !props.switching ? orbit : null} tracked={tracked} centre={centre} />
              <Lights size={ship?.size} target={ship?.target} motion={motion} globe={props.globe && !props.switching} />
              <OrbitalSky motion={motion} centre={centre} radius={RADIUS} />
              <Suspense fallback={null}><EarthBelow motion={motion} centre={centre} /></Suspense>
              <Navigation {...props} centre={centre} ship={ship} orbit={orbit ?? (props.switching ? previous.current : null)} tracked={tracked} />
            </MotionContext.Provider>
            <Effects bloom={0.9} threshold={0.88} />
          </Canvas>
          <div className="orbit-hud" ref={setHud} />
          <div className="ship-hud" hidden={props.globe}>{children}</div>
        </div>
        {orbitPage}
      </PortsContext.Provider>
    </MotionContext.Provider>
  );
}

type Tracked = React.MutableRefObject<THREE.Vector3>;

function PassClock({ motion, active, orbit, tracked, centre }: {
  motion: OrbitalMotion; active: boolean; orbit: OrbitScene | null; tracked: Tracked; centre: THREE.Vector3;
}) {
  useFrame((_, dt) => {
    motion.tick(dt, active, orbit?.clock.current.vis);
    if (orbit?.focus != null) {
      const up = motion.radial.subVectors(tracked.current, centre);
      motion.illuminate(up.normalize(), tracked.current.distanceTo(centre) / 1000);
    } else if (orbit) {
      // The global light illuminates all spacecraft. The node shader
      // evaluates the individual eclipses for this distant view.
      motion.light = 1;
      motion.clearance = motion.elevation = 1;
    }
  }, -1.5);
  return null;
}

type Pose = { eye: THREE.Vector3; target: THREE.Vector3 };
const pose = (): Pose => ({ eye: new THREE.Vector3(), target: new THREE.Vector3() });
const smooth = (x: number) => THREE.MathUtils.smoothstep(x, 0, 1);
const homeDirection = new THREE.Vector3(0.56, 0.78, 0.46).normalize();
const axis = new THREE.Vector3(), q = new THREE.Quaternion(), turn = new THREE.Quaternion();
const ray = new THREE.Vector3(), normal = new THREE.Vector3();

// Interpolate around the sphere instead of cutting through it. The first
// kilometres are logarithmic so the small hardware stays legible at takeoff.
function flightPose(out: Pose, close: Pose, far: Pose, centre: THREE.Vector3, t: number) {
  const u = smooth(t);
  const world = smooth((u - 0.44) / 0.56);
  const start = ray.subVectors(close.eye, close.target).length();
  const end = far.eye.distanceTo(centre);
  const height = normal.subVectors(close.target, centre).length();
  normal.normalize();
  axis.subVectors(far.eye, centre).normalize();
  turn.setFromUnitVectors(normal, axis);
  q.identity().slerp(turn, world);
  const range = Math.max(0.1, start);
  const travel = Math.expm1(Math.log1p(Math.max(0, end - height - range) / range) * (1 - (1 - u) ** 1.65))
    * range / Math.max(1, end - height - range);
  const dist = range + (end - height - range) * travel;
  // Lift gently above the horizon even when the visitor starts beneath the bus.
  ray.normalize();
  const up = ray.dot(normal);
  ray.addScaledVector(normal, (0.46 - up) * smooth(u / 0.27));
  ray.normalize().lerp(normal, world).normalize().applyQuaternion(q);
  normal.applyQuaternion(q);
  out.eye.copy(centre).addScaledVector(normal, height).addScaledVector(ray, dist);
  out.target.copy(centre).addScaledVector(normal, height * (1 - world));
}

function Navigation({ ship, centre, globe, orbit, switching, onArrive, tracked }: StageProps & {
  ship: Ship | null; centre: THREE.Vector3; orbit: OrbitScene | null; tracked: Tracked;
}) {
  const minimum = useMemo(() => RADIUS + 120000 + Math.max(0, ...(orbit?.groups.map(g => g.scenario.satellite.altitude_km * 1000) ?? [])), [orbit?.groups]);
  const hardware = useRef<THREE.Group>(null);
  const fleet = useRef<THREE.Group>(null);
  const motion = useContext(MotionContext)!;
  const closeKey = globe && orbit?.focus != null ? orbit.groups[orbit.focus]?.key : null;
  const design = globe && orbit?.focus != null ? orbit.groups[orbit.focus]?.assembly : undefined;
  const trussSpan = useMemo(() => design ? assemblyView(design).span : undefined,[design]);
  const mode = !globe ? "ship" : closeKey ?? "world";
  const [lastFocus, setLastFocus] = useState<string | null>(null);
  useLayoutEffect(() => { if (closeKey) setLastFocus(closeKey); }, [closeKey]);
  const retained = !closeKey && lastFocus && orbit ? orbit.groups.findIndex(g => g.key === lastFocus) : -1;
  const reduced = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const state = useMemo(() => ({
    mode: "", viaWorld: false, reset: -1, progress: 1, ship: pose(), far: pose(), near: pose(), out: pose(), before: pose(),
    prev: new THREE.Vector3(), eyeDir: new THREE.Vector3(), ready: false,
  }), []);
  useFrame(({ camera, controls, gl }, delta) => {
    const ctl = controls as unknown as { target: THREE.Vector3; autoRotate: boolean; enabled: boolean; minDistance: number; maxDistance: number; update: () => void } | null;
    if (!ctl || (!globe && !ship)) return;
    ctl.autoRotate = !!ship?.spin && !globe && !switching && motion.speed > 0;
    const s = state;
    if (ship && ship.reset !== s.reset) {
      s.ship.target.fromArray(ship.target ?? [0, 0, 0]);
      s.ship.eye.fromArray(ship.dir).multiplyScalar(ship.distance ?? ship.size * 2.3 + 5).add(s.ship.target);
      const cam = new URLSearchParams(location.search).get("cam")?.split(",").map(Number);
      if (!ship.reset && cam && cam.length >= 3 && cam.every(Number.isFinite)) {
        s.ship.eye.fromArray(cam);
        s.ship.target.set(cam[3] ?? 0, cam[4] ?? 0, cam[5] ?? 0);
      }
      if (s.reset >= 0 && mode === "ship") s.mode = "";
      s.reset = ship.reset;
    }
    const entering = mode !== s.mode;
    const zoom = mode !== "world";
    if (entering) {
      s.viaWorld = !!s.mode && s.mode !== "world" && zoom;
      s.before.eye.copy(camera.position);
      s.before.target.copy(ctl.target);
      if (s.mode === "ship") {
        s.ship.eye.copy(camera.position);
        s.ship.target.copy(ctl.target);
      }
      if (s.mode === "world" && s.progress === 1) s.far.eye.copy(camera.position);
      if (s.mode === "world" && s.progress < 1 && zoom) s.viaWorld = true;
      if (!s.mode) s.far.eye.copy(centre).addScaledVector(homeDirection, 4.15 * RADIUS);
      s.far.target.copy(centre);
      s.progress = !s.mode || reduced ? 1 : 0;
      s.mode = mode;
      s.ready = false;
    }
    if (closeKey && orbit && orbit.focus != null) {
      const span = Math.max(3, trussSpan ?? orbit.results[orbit.focus]?.node.span_m ?? 50);
      s.near.target.copy(tracked.current);
      s.eyeDir.subVectors(tracked.current, centre).normalize().addScaledVector(homeDirection, 0.9).normalize();
      s.near.eye.copy(tracked.current).addScaledVector(s.eyeDir, span * 2.4);
      if (s.ready) {
        camera.position.add(s.eyeDir.subVectors(tracked.current, s.prev));
        ctl.target.copy(tracked.current);
      }
      s.prev.copy(tracked.current);
    }
    const moving = s.progress < 1;
    const close = closeKey ? s.near : s.ship;
    if (moving || entering) {
      s.progress = Math.min(1, s.progress + Math.min(delta, 0.135) / 2.35);
      if (s.viaWorld) {
        const outward = s.progress < 0.5;
        flightPose(s.out, outward ? s.before : close, s.far, centre, 2 * (outward ? s.progress : 1 - s.progress));
      } else if (zoom) flightPose(s.out, close, s.far, centre, 1 - s.progress);
      else flightPose(s.out, s.before, s.far, centre, s.progress);
      if (!moving) {
        const to = zoom ? close : s.far;
        s.out.eye.copy(to.eye); s.out.target.copy(to.target);
      }
      camera.position.copy(s.out.eye);
      ctl.target.copy(s.out.target);
    }
    ctl.enabled = s.progress === 1;
    ctl.minDistance = !ctl.enabled || zoom ? 0.3 : minimum;
    ctl.maxDistance = ctl.enabled && zoom ? 150000 : RADIUS * 14;
    if (moving || entering) ctl.update();
    if (s.progress === 1 && !s.ready) {
      s.ready = true;
      if (!closeKey && lastFocus) setLastFocus(null);
      if (switching) onArrive();
    }
    const dist = camera.position.distanceTo(ctl.target);
    const near = Math.min(4000, Math.max(0.005, dist / 500));
    if (Math.abs(camera.near - near) > near * 0.25) { camera.near = near; camera.updateProjectionMatrix(); }
    const show = !!ship && (mode === "ship" || moving) && camera.position.length() < ship.size * 240 + 200;
    // The local shadow frustum only covers the builder. Keep the existing
    // shadow map allocated during travel, without rendering it at globe scale.
    // Lights refreshes local shadows as the simulated Sun moves.
    gl.shadowMap.autoUpdate = false;
    if (show && (entering || !hardware.current?.visible)) gl.shadowMap.needsUpdate = true;
    if (hardware.current) {
      hardware.current.visible = show;
      hardware.current.matrixWorldAutoUpdate = show;
    }
    if (fleet.current) fleet.current.visible = (globe || switching) && (closeKey !== null || camera.position.length() > 90000);
  });
  return (
    <>
      <OrbitControls makeDefault enableDamping zoomToCursor={!globe} enablePan={!globe} mouseButtons={NAV_BUTTONS}
        autoRotateSpeed={0.36} onStart={ship?.onStart} />
      <group ref={hardware} name="builder">{ship?.children}</group>
      <group ref={fleet} position={centre} scale={RADIUS}>
        {orbit && <ConstellationGlobe {...orbit} focus={orbit.focus ?? (retained >= 0 ? retained : null)} tracked={tracked} centre={centre} radius={RADIUS} switching={switching || retained >= 0} />}
      </group>
    </>
  );
}
