// Mouse and keyboard together, like a 3D editor:
// - left drag turns around the model, middle drag (or Shift + left) moves sideways, the wheel
//   zooms toward the cursor (set on OrbitControls, see NAV_BUTTONS);
// - hold the right button to fly: the mouse aims the view and W A S D (Z Q S D on AZERTY, read by
//   physical key) move along it, Q / E (A / E on AZERTY) go down and up, Shift goes faster.
//   The keys also work without the right button;
// - double-click a part to centre the view on it.
// Camera and orbit target always move together, so letting go of the right button leaves
// the mouse turning around the point in front of you.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

const MOVE: Record<string, [number, number, number]> = {
  KeyW: [0, 0, 1], ArrowUp: [0, 0, 1],
  KeyS: [0, 0, -1], ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0], ArrowRight: [1, 0, 0],
  KeyE: [0, 1, 0], KeyR: [0, 1, 0], Space: [0, 1, 0],
  KeyQ: [0, -1, 0], KeyF: [0, -1, 0],
};

/** OrbitControls buttons: left turns, middle moves; right is left free for flying. */
export const NAV_BUTTONS = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: -1 as unknown as THREE.MOUSE };

const typing = (el: Element | null) => !!el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable);

type Controls = { target: THREE.Vector3; update: () => void; autoRotate?: boolean; enabled: boolean };

/** `scale`: scene size used to set the speed (half the model's largest extent). */
export default function KeyFly({ scale }: { scale: number }) {
  const keys = useRef(new Set<string>());
  const flying = useRef(false);
  const look = useRef({ dx: 0, dy: 0 });
  const glide = useRef<{ from: THREE.Vector3; to: THREE.Vector3; camFrom: THREE.Vector3; camTo: THREE.Vector3; t: number } | null>(null);
  const { camera, gl, scene } = useThree();
  const controls = useThree((st) => st.controls) as unknown as Controls | null;

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (typing(document.activeElement) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (MOVE[e.code] || e.code.startsWith("Shift")) {
        keys.current.add(e.code);
        if (MOVE[e.code]) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    const clear = () => { keys.current.clear(); flying.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);

  // Right button held: the mouse aims the camera.
  useEffect(() => {
    const el = gl.domElement;
    const menu = (e: Event) => e.preventDefault();
    const pdown = (e: PointerEvent) => {
      if (e.button !== 2) return;
      flying.current = true;
      glide.current = null;
      look.current.dx = look.current.dy = 0;
      if (controls?.autoRotate) controls.autoRotate = false;
    };
    const pmove = (e: PointerEvent) => {
      if (!flying.current) return;
      look.current.dx += e.movementX;
      look.current.dy += e.movementY;
    };
    const pup = (e: PointerEvent) => { if (e.button === 2) flying.current = false; };
    el.addEventListener("contextmenu", menu);
    el.addEventListener("pointerdown", pdown);
    window.addEventListener("pointermove", pmove);
    window.addEventListener("pointerup", pup);
    return () => {
      el.removeEventListener("contextmenu", menu);
      el.removeEventListener("pointerdown", pdown);
      window.removeEventListener("pointermove", pmove);
      window.removeEventListener("pointerup", pup);
    };
  }, [gl, controls]);

  // Double-click a part: glide the view onto it.
  useEffect(() => {
    const el = gl.domElement;
    const ray = new THREE.Raycaster();
    const dbl = (e: MouseEvent) => {
      if (!controls) return;
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      // Parts only: skip the Earth, the stars and anything far beyond the model.
      ray.far = Math.max(scale * 12, camera.position.distanceTo(controls.target) * 4);
      const hit = ray.intersectObjects(scene.children, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
      if (!hit) return;
      const off = camera.position.clone().sub(controls.target);
      const size = new THREE.Box3().setFromObject(hit.object).getSize(new THREE.Vector3()).length();
      const dist = Math.min(off.length(), Math.max(size * 2.5, scale * 0.15, 0.6));
      glide.current = {
        from: controls.target.clone(), to: hit.point.clone(),
        camFrom: camera.position.clone(), camTo: hit.point.clone().add(off.setLength(dist)), t: 0,
      };
      if (controls.autoRotate) controls.autoRotate = false;
    };
    el.addEventListener("dblclick", dbl);
    return () => el.removeEventListener("dblclick", dbl);
  }, [gl, camera, scene, controls, scale]);

  const fwd = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const step = useRef(new THREE.Vector3());
  const q = useRef(new THREE.Quaternion());
  useFrame((_, dt) => {
    if (!controls) return;
    const d = Math.min(dt, 0.05);
    const g = glide.current;
    if (g) {
      g.t = Math.min(1, g.t + d / 0.45);
      const e = 1 - (1 - g.t) ** 3;
      controls.target.lerpVectors(g.from, g.to, e);
      camera.position.lerpVectors(g.camFrom, g.camTo, e);
      controls.update();
      if (g.t >= 1) glide.current = null;
      return;
    }
    // Aim: turn the view around the camera itself (yaw about up, pitch about the right axis).
    const L = look.current;
    if (flying.current && (L.dx || L.dy)) {
      const off = controls.target.clone().sub(camera.position);
      const k = 0.0032;
      q.current.setFromAxisAngle(camera.up, -L.dx * k);
      off.applyQuaternion(q.current);
      right.current.crossVectors(off, camera.up).normalize();
      const pitched = off.clone().applyAxisAngle(right.current, -L.dy * k);
      // Stop just short of straight up or down.
      if (Math.abs(pitched.clone().normalize().dot(camera.up)) < 0.985) off.copy(pitched);
      controls.target.copy(camera.position).add(off);
      L.dx = L.dy = 0;
      controls.update();
    }
    const ks = keys.current;
    if (![...ks].some((c) => MOVE[c])) return;
    if (controls.autoRotate) controls.autoRotate = false;
    camera.getWorldDirection(fwd.current);
    right.current.crossVectors(fwd.current, camera.up).normalize();
    const s = step.current.set(0, 0, 0);
    for (const c of ks) {
      const m = MOVE[c];
      if (!m) continue;
      s.addScaledVector(right.current, m[0]).addScaledVector(camera.up, m[1]).addScaledVector(fwd.current, m[2]);
    }
    if (s.lengthSq() === 0) return;
    // Speed follows the zoom: close up you creep along a rack, far out you cross the station.
    const dist = camera.position.distanceTo(controls.target);
    const speed = Math.max(0.5, Math.min(dist, scale * 3)) * 0.9 * (ks.has("ShiftLeft") || ks.has("ShiftRight") ? 4 : 1);
    s.normalize().multiplyScalar(speed * d);
    camera.position.add(s);
    controls.target.add(s);
    controls.update();
  });
  return null;
}
