import { motion } from "motion/react";
import { useId } from "react";

/** Pill segmented control with a sliding highlight. */
export default function Seg<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          {value === o.id ? <motion.span layoutId={`pill-${id}`} className="pill" transition={{ type: "spring", stiffness: 500, damping: 40 }} /> : null}
          <span style={{ position: "relative" }}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
