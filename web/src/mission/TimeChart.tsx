import { useEffect, useRef, useState } from "react";

export interface Series {
  id: string;
  label: string;
  color: string;
  values: number[];
  dashed?: boolean;
}

/** Line chart over time with shaded spans (eclipse), reference lines and a shared crosshair. */
export default function TimeChart({
  title, x, series, yMin, yMax, yTicks, fmtY, fmtX, xTicks, bands = [], refs = [], vlines = [], hover, onHover, height = 190, legend = true,
}: {
  title: string;
  x: number[];
  series: Series[];
  yMin: number; yMax: number; yTicks: number[];
  fmtY: (v: number) => string;
  fmtX: (v: number) => string;
  xTicks: number[];
  bands?: [number, number][];
  refs?: { y: number; label: string }[];
  vlines?: { x: number; label: string }[];
  /** Shared hover position (in x units), null when out. */
  hover: number | null;
  onHover: (x: number | null) => void;
  height?: number;
  legend?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = { l: 46, r: 14, t: 10, b: 26 };
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const x0 = x[0];
  const x1 = x[x.length - 1];
  const sx = (v: number) => pad.l + ((v - x0) / Math.max(1e-9, x1 - x0)) * iw;
  const sy = (v: number) => pad.t + (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / Math.max(1e-9, yMax - yMin)) * ih;
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${sx(x[i]).toFixed(1)},${sy(v).toFixed(1)}`).join("");

  // Nearest sample to the hovered x.
  let hi = -1;
  if (hover !== null && x.length) {
    let best = Infinity;
    for (let i = 0; i < x.length; i++) {
      const dd = Math.abs(x[i] - hover);
      if (dd < best) { best = dd; hi = i; }
    }
  }
  const move = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * iw;
    onHover(x0 + (Math.max(0, Math.min(iw, px)) / iw) * (x1 - x0));
  };
  const tipLeft = hi >= 0 ? sx(x[hi]) : 0;
  const flip = tipLeft > w - 190;

  return (
    <figure className="tc" ref={wrap}>
      <figcaption className="tc-head">
        <span className="tc-title">{title}</span>
        {legend && series.length > 1 ? (
          <span className="tc-legend">
            {series.map((s) => (
              <span key={s.id}><i style={{ background: s.color }} className={s.dashed ? "dashed" : ""} />{s.label}</span>
            ))}
          </span>
        ) : null}
      </figcaption>
      <div className="tc-plot">
        <svg width={w} height={height} role="img" aria-label={title}>
          {bands.map(([a, b], i) => (
            <rect key={i} className="tc-band" x={sx(a)} y={pad.t} width={Math.max(0, sx(b) - sx(a))} height={ih} />
          ))}
          {yTicks.map((t) => (
            <g key={t}>
              <line className="tc-grid" x1={pad.l} x2={w - pad.r} y1={sy(t)} y2={sy(t)} />
              <text className="tc-tick" x={pad.l - 8} y={sy(t)} dy="0.32em" textAnchor="end">{fmtY(t)}</text>
            </g>
          ))}
          {xTicks.filter((_, i) => w >= 520 || i % 2 === 0).map((t) => (
            <text key={t} className="tc-tick" x={sx(t)} y={height - 6} textAnchor="middle">{fmtX(t)}</text>
          ))}
          {refs.map((r) => (
            <g key={r.label}>
              <line className="tc-ref" x1={pad.l} x2={w - pad.r} y1={sy(r.y)} y2={sy(r.y)} />
              <text className="tc-ref-l" x={w - pad.r - 2} y={sy(r.y) - 5} textAnchor="end">{r.label}</text>
            </g>
          ))}
          {vlines.map((v) => (
            <g key={v.label}>
              <line className="tc-ref" x1={sx(v.x)} x2={sx(v.x)} y1={pad.t} y2={pad.t + ih} />
              <text className="tc-ref-l" x={sx(v.x) + 5} y={pad.t + 10}>{v.label}</text>
            </g>
          ))}
          {series.map((s) => (
            <path key={s.id} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? "5 4" : undefined} />
          ))}
          {hi >= 0 ? (
            <g>
              <line className="tc-cross" x1={sx(x[hi])} x2={sx(x[hi])} y1={pad.t} y2={pad.t + ih} />
              {series.map((s) => (
                <circle key={s.id} cx={sx(x[hi])} cy={sy(s.values[hi])} r={4.5} fill={s.color} stroke="var(--bg-1)" strokeWidth={2} />
              ))}
            </g>
          ) : null}
          <rect x={pad.l} y={pad.t} width={iw} height={ih} fill="transparent" onPointerMove={move} onPointerDown={move} onPointerLeave={() => onHover(null)} style={{ touchAction: "pan-y" }} />
        </svg>
        {hi >= 0 ? (
          <div className="tc-tip" style={{ left: flip ? tipLeft - 12 : tipLeft + 12, transform: flip ? "translateX(-100%)" : undefined }}>
            <div className="tc-tip-x">{fmtX(x[hi])}</div>
            {series.map((s) => (
              <div key={s.id} className="tc-tip-r">
                <i style={{ background: s.color }} />
                <span>{s.label}</span>
                <b className="num">{fmtY(s.values[hi])}</b>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </figure>
  );
}
