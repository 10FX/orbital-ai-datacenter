import { type CSSProperties, type ReactNode, type Ref } from "react";
import "./controls.css";

/**
 * One button for a run: pressed, it widens into the run's progress bar (press again to stop), and
 * becomes a button again at the end. `value` goes from 0 to 1; leave it out to drive the CSS
 * variable --p through `barRef`, without a render per frame.
 */
export default function ProgressButton({ running, value, label, runningLabel, onClick, className = "", bar, barRef, title, icon, stopIcon = true }: {
  running: boolean; value?: number; label: ReactNode; runningLabel: ReactNode; onClick: () => void; className?: string;
  /** Width of the bar, in px. */
  bar?: number; barRef?: Ref<HTMLButtonElement>; title?: string; icon?: ReactNode; stopIcon?: boolean;
}) {
  const inside = running ? (
    <>
      {stopIcon ? <svg width="9" height="9" viewBox="0 0 10 10" fill="currentColor" aria-hidden><rect width="10" height="10" rx="2" /></svg> : null}
      {runningLabel}
    </>
  ) : (
    <>{icon}{label}</>
  );
  const style = { ...(bar ? { "--bar": `${bar}px` } : null), ...(value === undefined ? null : { "--p": running ? value : 1 }) } as CSSProperties;
  return (
    <button ref={barRef} type="button" className={`pbtn ${className}`} data-running={running || undefined} data-smooth={value !== undefined || undefined} style={style} onClick={onClick} title={title}>
      <span className="pbtn-l num">{inside}</span>
      <span className="pbtn-l pbtn-over num" aria-hidden>{inside}</span>
    </button>
  );
}
