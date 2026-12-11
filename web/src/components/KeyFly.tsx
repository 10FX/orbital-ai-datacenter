// Fly through the 3D scene with the keyboard: WASD on QWERTY, ZQSD on AZERTY (same physical
// keys, read by position), R / F to rise and sink, Shift to go faster. Camera and orbit
// target move together, so the mouse keeps turning around the new point.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

const MOVE: Record<string, [number, number, number]> = {
  KeyW: [0, 0, 1], ArrowUp: [0, 0, 1],
  KeyS: [0, 0, -1], ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0], ArrowRight: [1, 0, 0],
  KeyR: [0, 1, 0], Space: [0, 1, 0],
  KeyF: [0, -1, 0],
};

const typing = (el: Element | null) => !!el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable);

/** `scale`: scene size used to set the speed (half the model's largest extent). */
export default function KeyFly({ scale }: { scale: number }) {
  const keys = useRef(new Set<string>());
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void; autoRotate?: boolean } | null };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (typing(document.activeElement) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (MOVE[e.code] || e.code.startsWith("Shift")) {
        keys.current.add(e.code);
        if (MOVE[e.code]) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    const clear = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);
  const fwd = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const step = useRef(new THREE.Vector3());
  useFrame((_, dt) => {
    const k = keys.current;
    if (!controls || ![...k].some((c) => MOVE[c])) return;
    if (controls.autoRotate) controls.autoRotate = false;
    camera.getWorldDirection(fwd.current);
    right.current.crossVectors(fwd.current, camera.up).normalize();
    const s = step.current.set(0, 0, 0);
    for (const c of k) {
      const m = MOVE[c];
      if (!m) continue;
      s.addScaledVector(right.current, m[0]).addScaledVector(camera.up, m[1]).addScaledVector(fwd.current, m[2]);
    }
    if (s.lengthSq() === 0) return;
    // Speed follows the zoom: close up you creep along a rack, far out you cross the station.
    const dist = camera.position.distanceTo(controls.target);
    const speed = Math.max(0.5, Math.min(dist, scale * 3)) * 0.9 * (k.has("ShiftLeft") || k.has("ShiftRight") ? 4 : 1);
    s.normalize().multiplyScalar(speed * Math.min(dt, 0.05));
    camera.position.add(s);
    controls.target.add(s);
    controls.update();
  });
  return null;
}
