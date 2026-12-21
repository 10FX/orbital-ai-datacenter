import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import "./controls.css";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "onClick"> & {
  checked: boolean;
  onChange: (on: boolean) => void;
  /** Milliseconds to let the thumb land before onChange, when the change moves the row elsewhere. */
  settle?: number;
};

/** On/off switch whose thumb is squashed against the end it lands on. */
export default function Switch({ checked, onChange, settle = 0, className = "", ...rest }: Props) {
  const [pending, setPending] = useState(false);
  const [live, setLive] = useState(false);
  const change = useRef(onChange);
  change.current = onChange;
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const on = pending ? !checked : checked;
  return (
    <button
      type="button" role="switch" aria-checked={on} className={`sw ${className}`} data-live={live || undefined} {...rest}
      onClick={(e) => {
        e.stopPropagation();
        if (pending) return;
        setLive(true);
        if (!settle) return change.current(!checked);
        setPending(true);
        timer.current = window.setTimeout(() => {
          setPending(false);
          change.current(!checked);
        }, settle);
      }}
    >
      <i aria-hidden />
    </button>
  );
}

/** A labelled switch on its own line. */
export function SwitchRow({ children, ...p }: Props & { children: ReactNode }) {
  return (
    <label className="sw-row">
      <span>{children}</span>
      <Switch {...p} />
    </label>
  );
}
