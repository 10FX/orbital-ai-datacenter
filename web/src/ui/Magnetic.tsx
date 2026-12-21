import { motion, useMotionValue, useSpring } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import "./controls.css";

const REACH = 56;
const PULL = 0.22;
// Never far enough to touch the button beside it.
const MAX_X = 9, MAX_Y = 6;
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

/** Leans towards the pointer as it comes near, and springs back. Mouse only. */
export default function Magnetic({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const x = useMotionValue(0), y = useMotionValue(0);
  const spring = { stiffness: 260, damping: 16, mass: 0.5 };
  const sx = useSpring(x, spring), sy = useSpring(y, spring);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
    const move = (e: PointerEvent) => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      // Centre at rest: the box measured minus where the spring has moved it.
      const dx = e.clientX - (r.left + r.width / 2 - sx.get()), dy = e.clientY - (r.top + r.height / 2 - sy.get());
      const out = Math.hypot(Math.max(0, Math.abs(dx) - r.width / 2), Math.max(0, Math.abs(dy) - r.height / 2));
      const k = out < REACH ? PULL * (1 - out / REACH) : 0;
      x.set(clamp(dx * k, MAX_X));
      y.set(clamp(dy * k, MAX_Y));
    };
    const rest = () => { x.set(0); y.set(0); };
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", rest);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", rest);
    };
  }, [x, y, sx, sy]);
  return <motion.span ref={ref} className="magnet" style={{ x: sx, y: sy }}>{children}</motion.span>;
}
