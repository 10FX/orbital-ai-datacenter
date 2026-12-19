// 3D model of one satellite (or a station of docked cells) built from the budgets, at real scale (metres).
// Every block keeps the dimensions the engine computes; materials, textures and lighting are
// only there to make it read like flight hardware. The Earth below is drawn at the angular
// size it has from the orbit's altitude, with the sun along +X (dawn-dusk orbit).
import { Canvas } from "@react-three/fiber";
import { Grid, OrbitControls, Stars } from "@react-three/drei";
import { Suspense, useMemo, useState } from "react";
import { catalog } from "../engine/catalog";
import type { ScenarioResult } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { COMPONENT_LABELS, fmt, mass } from "../format";
import { getLang, t } from "../i18n";
import { COMPONENT_LABELS_FR } from "../i18n/domain";
import { FleetBeams } from "./hardware/FleetBeams";
import { PullBack, type OrbitFlight } from "./OrbitFlight";
import Effects from "./Effects";
import GraphicsHud from "./GraphicsHud";
import KeyFly, { NAV_BUTTONS } from "./KeyFly";
import { useGraphics } from "./graphics";
import { isMobile } from "./earth";
import { KitProvider, useKit } from "./hardware/kit";
import { HoverProvider, type HoverApi } from "./hardware/parts";
import { SatelliteHardware, satLayout } from "./hardware/Satellite";
import { StationCells, stationGrid } from "./hardware/Station";
import { RACK } from "./hardware/dims";
import { Batch } from "./hardware/batch";
import { ALL_PARTS, usePreloadParts } from "./hardware/models";
import { Astronaut, CameraKeeper, EarthBelow, Lights, ScaleRefs, SunDisc, earthDistance } from "./hardware/scene";

interface Props {
  flight?: OrbitFlight | null;
  scenario: Scenario;
  result: ScenarioResult;
  highlight: string | null;
  onHover: (k: string | null) => void;
}

interface Hover { key: string; extra: string; x: number; y: number }

export default function SatelliteView({ scenario, result, highlight, onHover, flight, bare = false }: Props & { bare?: boolean }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const [grid, setGrid] = useState(false);
  const [spin, setSpin] = useState(true);
  const [reset, setReset] = useState(0);
  const kit = useKit(highlight);
  const hoverApi = useMemo<HoverApi>(() => ({
    enter: (k, extra, e) => { setHover({ key: k, extra, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY }); onHover(k); },
    leave: () => { setHover(null); onHover(null); },
  }), [onHover]);
  const mobile = useMemo(isMobile, []);
  const { gfx } = useGraphics();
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
  const D = earthDistance(size);
  usePreloadParts(ALL_PARTS);
  // Built once per design: the tooltip and highlight must not re-render every piece on each move.
  const body = useMemo(() => (
    <>
            {station ? <StationCells s={s} design={scenario.satellite} cells={result.node.cells} /> : (
              <>
                <SatelliteHardware s={s} design={scenario.satellite} />
                <Astronaut position={[lay.hx + 1.1, 0, -lay.hz * 0.4]} />
              </>
            )}
    </>
  ), [station, s, scenario.satellite, result.node.cells, lay.hx, lay.hz]);

  return (
    <>
      <Canvas
        camera={{ fov: 45, position: [40, 25, 40] }}
        shadows
        gl={{ antialias: false, powerPreference: "high-performance", logarithmicDepthBuffer: true }}
        style={{ background: "#000" }}
      >
        <Lights size={size} />
        <Stars key={gfx.stars} radius={D * 2.5} depth={D * 0.5} count={Math.round((mobile ? 2500 : 5000) * gfx.stars)} factor={D * 0.09} saturation={0.2} fade />
        <SunDisc size={size} />
        <Suspense fallback={null}>
          <EarthBelow size={size} altitudeKm={scenario.satellite.altitude_km} periodMin={s.orbit.period_min} />
        </Suspense>
        <KitProvider value={kit}>
          <HoverProvider value={hoverApi}>
            <Batch enter={hoverApi.enter} leave={hoverApi.leave}>
            {body}
            </Batch>
          </HoverProvider>
        </KitProvider>
        {bare || flight ? null : station && cellGrid ? <ScaleRefs y={0} z={cellGrid.spanZ / 2 + 80} upright /> : <ScaleRefs y={-size * 0.9} />}
        {grid ? (
          <Grid position={station ? [-20, 0, 0] : [0, -size * 0.9 - 0.5, 0]} rotation={station ? [0, 0, Math.PI / 2] : [0, 0, 0]} args={[10, 10]} cellSize={station ? 10 : 1} sectionSize={station ? 100 : 10} infiniteGrid fadeDistance={size * 6} cellColor="#1b2540" sectionColor="#2b3a66" />
        ) : null}
        <FleetBeams scenario={scenario} size={size} />
        {flight && <PullBack flight={flight} size={size} />}
        <OrbitControls enabled={!flight} makeDefault enableDamping zoomToCursor mouseButtons={NAV_BUTTONS} autoRotate={spin && !flight} autoRotateSpeed={0.4} onStart={() => setSpin(false)} minDistance={0.3} maxDistance={D * 0.3} />
        <CameraKeeper size={size} reset={reset} dir={[0.55, 0.47, 0.95]} />
        {bare ? null : <KeyFly scale={size} />}
        <Effects bloom={0.9} threshold={0.9} />
      </Canvas>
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
        <GraphicsHud fly />
        <label className="check">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> {t.views.scaleGrid(station ? "10 m / 100 m" : "1 m / 10 m")}
        </label>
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
