// Map of the ranges: one bar per limit on a log axis of compute power, the band every limit
// allows in colour, the chosen size as a mark. Reads a Band from ranges.ts.
import { power } from "../format";
import { limitLabel } from "../i18n/domain";
import { tr } from "../i18n/tr";
import type { Scenario } from "../engine/types";
import type { Band } from "./ranges";

const W = 1000, LABEL = 340, PAD = 24, ROW = 28, TOP = 8;

export default function RangeMap({ band, kw, sc, onLimit }: { band: Band; kw: number; sc: Scenario; onLimit?: (id: string) => void }) {
  const vals = band.ranges.flatMap((r) => [r.lo_kw, r.hi_kw]).filter((x): x is number => x !== null);
  vals.push(kw);
  const x0 = 10 ** Math.floor(Math.log10(Math.max(1, Math.min(...vals) / 3)));
  const x1 = 10 ** Math.ceil(Math.log10(Math.max(...vals) * 3));
  const X = (v: number) => LABEL + ((Math.log10(Math.min(x1, Math.max(x0, v))) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0))) * (W - LABEL - PAD);
  const rows = band.ranges;
  const H = TOP + (rows.length + 1) * ROW + 30;
  const ticks: number[] = [];
  for (let t = x0; t <= x1 * 1.001; t *= 10) ticks.push(t);
  const yBand = TOP + rows.length * ROW;
  return (
    <svg className="rmap" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr("Range each limit allows", "Plage permise par chaque limite")}>
      {ticks.map((t) => (
        <g key={t}>
          <line className="rmap-grid" x1={X(t)} x2={X(t)} y1={TOP} y2={H - 24} />
          <text className="rmap-tick" x={X(t)} y={H - 8} textAnchor="middle">{power(t)}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const y = TOP + i * ROW;
        const a = X(r.lo_kw ?? x0), b = X(r.hi_kw ?? x1);
        return (
          <g key={r.id} className={onLimit ? "rmap-row link" : "rmap-row"} onClick={() => onLimit?.(r.id)}>
            <text className="rmap-l" x={LABEL - 12} y={y + ROW / 2 + 4} textAnchor="end">{limitLabel(r, sc)}</text>
            <rect className="rmap-track" x={LABEL} y={y + 8} width={W - LABEL - PAD} height={ROW - 16} rx={5} />
            {r.never ? (
              <text className="rmap-never" x={LABEL + 8} y={y + ROW / 2 + 4}>{tr("exceeded at every size", "dépassée à toutes les tailles")}</text>
            ) : (
              <rect className={`rmap-ok ${r.kind === "heritage" ? "soft" : ""}`} x={a} y={y + 8} width={Math.max(2, b - a)} height={ROW - 16} rx={5} />
            )}
          </g>
        );
      })}
      <g>
        <text className="rmap-l strong" x={LABEL - 12} y={yBand + ROW / 2 + 4} textAnchor="end">{tr("Possible range", "Plage possible")}</text>
        <rect className="rmap-track" x={LABEL} y={yBand + 6} width={W - LABEL - PAD} height={ROW - 12} rx={6} />
        {band.lo_kw !== null && band.hi_kw !== null ? (
          <rect className="rmap-band" x={X(band.lo_kw)} y={yBand + 6} width={Math.max(3, X(band.hi_kw) - X(band.lo_kw))} height={ROW - 12} rx={6} />
        ) : (
          <text className="rmap-never" x={LABEL + 8} y={yBand + ROW / 2 + 4}>{tr("empty: two limits cross", "vide : deux limites se croisent")}</text>
        )}
      </g>
      <line className="rmap-mark" x1={X(kw)} x2={X(kw)} y1={TOP} y2={yBand + ROW} />
    </svg>
  );
}
