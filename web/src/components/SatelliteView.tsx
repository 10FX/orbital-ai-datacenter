// 3D model of one satellite (or a station of docked cells) built from the budgets, at real scale (metres).
// Every block keeps the dimensions the engine computes; materials, textures and lighting are
// only there to make it read like flight hardware. The Earth below is drawn at the angular
// size it has from the orbit's altitude, with +X normal to the selected plane.
import { Grid } from "@react-three/drei";
import { useMemo, useState } from "react";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { COMPONENT_LABELS, fmt, mass } from "../format";
import { getLang, t } from "../i18n";
import { COMPONENT_LABELS_FR } from "../i18n/domain";
import { FleetBeams } from "./hardware/FleetBeams";
import { ShipLayer } from "./OrbitFlight";
import GraphicsHud from "./GraphicsHud";
import KeyFly from "./KeyFly";
import { KitProvider, useKit } from "./hardware/kit";
import { HoverProvider, type HoverApi } from "./hardware/parts";
import { SatelliteHardware, satLayout } from "./hardware/Satellite";
import { StationCells, stationGrid } from "./hardware/Station";
import { RACK } from "./hardware/dims";
import { PlaybackRoot, useAssemblyPlayback } from "./hardware/AssemblyMotion";
import { Batch } from "./hardware/batch";
import { ScaleRefs } from "./hardware/scene";

interface Props {
  flight?: boolean;
  scenario: Scenario;
  result: ScenarioResult;
  highlight: string | null;
  onHover: (k: string | null) => void;
}

interface Hover { key: string; extra: string; x: number; y: number }

export default function SatelliteView({ scenario, result, highlight, onHover, flight, bare = false }: Props & { bare?: boolean }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const assembly=useAssemblyPlayback();
  const [cutaway, setCutaway] = useState(false);
  const [grid, setGrid] = useState(false);
  const [showScale, setShowScale] = useState(false);
  const [spin, setSpin] = useState(true);
  const [reset, setReset] = useState(0);
  const kit = useKit(highlight);
  const hoverApi = useMemo<HoverApi>(() => ({
    enter: (k, extra, e) => { setHover({ key: k, extra, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY }); onHover(k); },
    leave: () => { setHover(null); onHover(null); },
  }), [onHover]);
  const station = scenario.node.type === "station";
  const s = result.sat;
  const lay = useMemo(() => satLayout(s, scenario.satellite), [s, scenario.satellite]);
  const cellGrid = useMemo(() => (station ? stationGrid(s, scenario.satellite, result.node.cells) : null), [station, s, scenario.satellite, result.node.cells]);
  // Framing distance is 2.3 x size: 0.65 x the largest side keeps the whole sheet in a 45° view.
  const size = cellGrid ? Math.max(cellGrid.spanY, cellGrid.spanZ) * 0.65 : lay.radius;
  const gpu = catalog.gpus.find((g) => g.id === scenario.satellite.gpu);
  const host = catalog.hosts.find((h) => h.id === s.parts.host);
  const packedL = gpu && host ? (gpu.stowed_l + host.l_per_gpu) * gpu.gpus_per_rack : 0;
  const rackRatio = packedL > 0 ? (RACK.w * RACK.h * RACK.d * 1000) / packedL : 1;
  // Built once per design: the tooltip and highlight must not re-render every piece on each move.
  const body = useMemo(() => station
    ? <StationCells s={s} design={scenario.satellite} cells={result.node.cells} />
    : <SatelliteHardware showEva cutaway={cutaway} s={s} design={scenario.satellite} />,
    [cutaway,station,s,scenario.satellite,result.node.cells]);

  return (
    <>
      <ShipLayer size={size} reset={reset} dir={[0.55, 0.55, 0.95]} spin={spin} onStart={() => setSpin(false)}>
        <KitProvider value={kit}>
          <HoverProvider value={hoverApi}>
            <Batch enter={hoverApi.enter} leave={hoverApi.leave}>
            <PlaybackRoot timeline={assembly.timeline}>{body}</PlaybackRoot>
            </Batch>
          </HoverProvider>
        </KitProvider>
        {bare || flight || !showScale ? null : station && cellGrid ? <ScaleRefs y={0} z={cellGrid.spanZ / 2 + 80} upright /> : <ScaleRefs y={-size * 0.9} />}
        {grid ? (
          <Grid position={station ? [-20, 0, 0] : [0, -size * 0.9 - 0.5, 0]} rotation={station ? [0, 0, Math.PI / 2] : [0, 0, 0]} args={[10, 10]} cellSize={station ? 10 : 1} sectionSize={station ? 100 : 10} infiniteGrid fadeDistance={size * 6} cellColor="#1b2540" sectionColor="#2b3a66" />
        ) : null}
        <FleetBeams scenario={scenario} size={size} />
        {!bare && !flight && <KeyFly scale={size} />}
      </ShipLayer>
      {hover ? (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <b>{(getLang() === "fr" ? COMPONENT_LABELS_FR : COMPONENT_LABELS)[hover.key]}</b> · {mass(s.mass_kg[hover.key as keyof typeof s.mass_kg] as number)} ·{" "}
          {fmt(s.volume_l[hover.key as keyof typeof s.volume_l] as number, 0)} {t.views.stowedL}
          {hover.extra ? <div className="muted">{hover.extra}</div> : null}
        </div>
      ) : null}
      {!bare ? (
        <>
      <div className="overlay tr">
        <button className="btn btn-ghost btn-sm" onClick={() => setReset((n) => n + 1)}>{t.views.recenter}</button>
        {!station && <button className="btn btn-ghost btn-sm" aria-pressed={cutaway} onClick={() => setCutaway(v=>!v)}>
          {getLang()==="fr" ? (cutaway ? "Extérieur" : "Vue en coupe") : (cutaway ? "Exterior" : "Cutaway")}
        </button>}
        {assembly.button}
        <GraphicsHud fly>
          <label className="check">
            <input type="checkbox" checked={showScale} onChange={(e) => setShowScale(e.target.checked)} />
            {t.views.issFootprint}
          </label>
          <label className="check">
            <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> {t.views.scaleGrid(station ? "10 m / 100 m" : "1 m / 10 m")}
          </label>
        </GraphicsHud>
      </div>
      <div className="overlay">
        {station ? (
          <>
            {t.views.stationCaption(fmt(result.node.cells, 0), fmt(result.node.span_m, 0), fmt(result.node.area_m2 / 1e6, 3), fmt(result.node.mass_kg / 1000, 0))}
            {cellGrid ? <div className="muted">{t.views.stationDrawn(fmt(cellGrid.spanZ, 0), fmt(cellGrid.spanY, 0), fmt(result.node.span_m, 0))}</div> : null}
            <div className="muted">{t.views.stationNote(fmt(scenario.satellite.altitude_km, 0))}</div>
          </>
        ) : (
          <>
            <b>{t.views.realScale}</b>
            {t.views.satCaption(fmt(s.geometry.wing_length_m, 1), fmt(s.geometry.wing_width_m, 1), s.geometry.rad_panels, fmt(s.geometry.rad_length_m, 1), fmt(s.geometry.rad_width_m, 1), s.geometry.racks)}
            <div className="muted">{t.views.satNote(fmt(scenario.satellite.altitude_km, 0))}</div>
            {rackRatio > 1.15 ? <div className="muted">{t.views.rackNote(fmt(rackRatio, 1))}</div> : null}
          </>
        )}
      </div>
        </>
      ) : null}
    </>
  );
}
