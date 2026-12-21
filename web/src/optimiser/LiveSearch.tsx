// NSGA-II running live in a Web Worker: each generation is drawn as it comes, cost against training time,
// and every design of the front opens in the builder.
import { useEffect, useMemo, useRef, useState } from "react";
import { getAssumptions } from "../app/assumptions";
import { catalog, presets } from "../engine/catalog";
import type { ReadinessMode, Scenario } from "../engine/types";
import { fmt, power } from "../format";
import { tr } from "../i18n/tr";
import ProgressButton from "../ui/ProgressButton";
import { pointScenario, type Generation, type Point } from "./nsga";
import type { NsgaRequest } from "./nsga.worker";

const W = 760, H = 340, PAD = { l: 54, r: 16, t: 14, b: 40 };
const DAYS = [10, 3000], COST = [0.3, 100];
const lx = (d: number) => PAD.l + ((Math.log10(d) - Math.log10(DAYS[0])) / (Math.log10(DAYS[1]) - Math.log10(DAYS[0]))) * (W - PAD.l - PAD.r);
const ly = (c: number) => H - PAD.b - ((Math.log10(c) - Math.log10(COST[0])) / (Math.log10(COST[1]) - Math.log10(COST[0]))) * (H - PAD.t - PAD.b);
const inside = (p: Point) => p.days >= DAYS[0] && p.days <= DAYS[1] && p.cost >= COST[0] && p.cost <= COST[1];

export default function LiveSearch({ model, strict, readiness, onLoad }: { model: string; strict: boolean; readiness: ReadinessMode; onLoad: (sc: Scenario) => void }) {
  const [gen, setGen] = useState<Generation | null>(null);
  const [running, setRunning] = useState(false);
  const [hover, setHover] = useState<Point | null>(null);
  const worker = useRef<Worker | null>(null);
  const seed = useRef(1);
  const GENS = 120;
  const base = useMemo<Scenario>(() => ({ ...structuredClone(presets.find((p) => p.id === "hybrid_diloco") ?? presets[0]), workload: model }), [model]);

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setRunning(false);
  };
  const start = () => {
    stop();
    const w = new Worker(new URL("./nsga.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<Generation | { done: true }>) => {
      if ("done" in e.data) stop();
      else setGen(e.data);
    };
    setGen(null);
    const req: NsgaRequest = { base, assumptions: getAssumptions(), pop: 100, gens: GENS, seed: seed.current++, strict, readiness, pauseMs: 40 };
    w.postMessage(req);
    worker.current = w;
    setRunning(true);
  };
  // A new question (model, heritage, parts) restarts the search; leaving the page stops it.
  useEffect(() => {
    setGen(null);
    if (worker.current) start();
    return undefined;
  }, [model, strict, readiness]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stop, []);

  const pts = gen?.points ?? [];
  const fullFront = pts.filter((p) => p.front).sort((a, b) => a.days - b.days);
  const front = fullFront.filter(inside);
  const open = (p: Point) => {
    const sc = pointScenario(p, base, catalog, readiness);
    onLoad({ ...sc, name: `${p.nodes} × ${power(p.nodeMw * 1000)}` });
  };
  const fastest = fullFront[0];

  return (
    <div className="nsg">
      <div className="nsg-bar">
        <ProgressButton
          className="btn btn-primary btn-sm" running={running} value={(gen?.gen ?? 0) / GENS} bar={280} onClick={running ? stop : start}
          title={running ? tr("Stop the search", "Arrêter la recherche") : undefined}
          label={gen ? tr("Run again", "Relancer") : tr("Run the search", "Lancer la recherche")}
          runningLabel={tr(`Stop, generation ${gen?.gen ?? 0} / ${GENS}`, `Arrêter, génération ${gen?.gen ?? 0} / ${GENS}`)}
        />
        <span className="op-count num">
          {gen
            ? tr(`${fmt(gen.evals, 0)} designs evaluated · ${fullFront.length} on the front`, `${fmt(gen.evals, 0)} designs évalués · ${fullFront.length} sur le front`)
            : tr("100 designs per generation, 120 generations, in a background thread.", "100 designs par génération, 120 générations, dans un fil en arrière-plan.")}
        </span>
      </div>
      <svg className="nsg-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr("Cost against training time", "Coût selon la durée d'entraînement")}>
        {[10, 30, 100, 300, 1000, 3000].map((d) => (
          <g key={d}>
            <line x1={lx(d)} x2={lx(d)} y1={PAD.t} y2={H - PAD.b} className="nsg-grid" />
            <text x={lx(d)} y={H - PAD.b + 18} className="nsg-tick" textAnchor="middle">{fmt(d, 0)}</text>
          </g>
        ))}
        {[0.3, 1, 3, 10, 30, 100].map((c) => (
          <g key={c}>
            <line x1={PAD.l} x2={W - PAD.r} y1={ly(c)} y2={ly(c)} className="nsg-grid" />
            <text x={PAD.l - 8} y={ly(c) + 4} className="nsg-tick" textAnchor="end">{c < 1 ? c : fmt(c, 0)}</text>
          </g>
        ))}
        <text x={(W + PAD.l) / 2} y={H - 6} className="nsg-axis" textAnchor="middle">{tr("Training time (days)", "Durée d'entraînement (jours)")}</text>
        <text x={14} y={(H - PAD.b + PAD.t) / 2} className="nsg-axis" textAnchor="middle" transform={`rotate(-90 14 ${(H - PAD.b + PAD.t) / 2})`}>{tr("Total cost (B$)", "Coût total (G$)")}</text>
        {pts.filter((p) => !p.front && inside(p)).map((p, i) => (
          <circle key={i} cx={lx(p.days)} cy={ly(p.cost)} r={2.6} className={p.ok ? "nsg-ok" : "nsg-bad"} />
        ))}
        {front.length > 1 ? <polyline className="nsg-line" points={front.map((p) => `${lx(p.days)},${ly(p.cost)}`).join(" ")} /> : null}
        {front.map((p, i) => (
          <circle key={`f${i}`} cx={lx(p.days)} cy={ly(p.cost)} r={hover === p ? 6 : 4} className={`nsg-front ${p.station ? "st" : ""}`} onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)} onClick={() => open(p)} />
        ))}
        {hover ? (
          <g transform={`translate(${Math.min(lx(hover.days) + 10, W - 210)},${Math.max(ly(hover.cost) - 46, PAD.t)})`} pointerEvents="none">
            <rect width={200} height={40} rx={8} className="nsg-tip" />
            <text x={10} y={16} className="nsg-tip-a">{`${hover.nodes} × ${power(hover.nodeMw * 1000)} ${hover.station ? tr("stations", "stations") : tr("satellites", "satellites")}`}</text>
            <text x={10} y={31} className="nsg-tip-b">{tr(`${fmt(hover.days, 0)} days · ${fmt(hover.cost, 1)} B$ · click to open`, `${fmt(hover.days, 0)} j · ${fmt(hover.cost, 1)} G$ · cliquer pour ouvrir`)}</text>
          </g>
        ) : null}
      </svg>
      <div className="nsg-legend">
        <span><i className="nsg-k front" />{tr("Front (satellites)", "Front (satellites)")}</span>
        <span><i className="nsg-k front st" />{tr("Front (assembled stations)", "Front (stations assemblées)")}</span>
        <span><i className="nsg-k ok" />{tr("Passes, dominated", "Passe, dominé")}</span>
        <span><i className="nsg-k bad" />{tr("Blocked by a limit", "Bloqué par une limite")}</span>
        {fastest ? <span className="nsg-best num">{tr(`Fastest that passes: ${fmt(fastest.days, 0)} days for ${fmt(fastest.cost, 1)} B$`, `Le plus rapide qui passe : ${fmt(fastest.days, 0)} jours pour ${fmt(fastest.cost, 1)} G$`)}</span> : null}
      </div>
    </div>
  );
}
