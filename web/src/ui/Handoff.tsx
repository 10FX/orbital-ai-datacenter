import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./controls.css";

/**
 * Loading that hands over to its result: a light scans a placeholder shaped like the table to come;
 * when the result is there, the light opens from where it stands and uncovers it.
 */
export default function Handoff({ ready, rows, label, children }: { ready: boolean; rows: number; label: string; children: () => ReactNode }) {
  const [phase, setPhase] = useState<"wait" | "pass" | "done">(ready ? "done" : "wait");
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState("0%");
  useLayoutEffect(() => {
    if (!ready) return setPhase("wait");
    if (phase !== "wait") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setPhase("done");
    setAt(getComputedStyle(box.current!).getPropertyValue("--ha").trim() || "0%");
    setPhase("pass");
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className="hand" data-phase={phase} aria-busy={!ready} style={{ "--at": at } as CSSProperties}
      onAnimationEnd={(e) => { if (e.animationName === "hand-open") setPhase("done"); }}>
      {ready ? <div className="hand-c">{children()}</div> : <span className="sr-only" role="status">{label}</span>}
      {phase !== "done" ? (
        <>
          <div className="hand-sk" aria-hidden>
            {Array.from({ length: rows + 1 }, (_, i) => (
              <div key={i} className="hand-row"><span /><span style={{ width: `${62 + ((i * 37) % 34)}%` }} /><span /><span /><span /></div>
            ))}
          </div>
          <div className="hand-beams" aria-hidden><i /><i /></div>
        </>
      ) : null}
    </div>
  );
}
