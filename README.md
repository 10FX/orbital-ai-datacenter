<div align="center">

# Orbital AI Datacenter

**How big can an AI datacenter in orbit get before physics says no?**

An open-source simulator that models every part of an AI satellite, rebuilds the projects announced so far, lets you design your own satellites and stations, fly them together in orbit, and searches every combination of today's technology for the best way to train a frontier model in space.

[**Live demo →**](https://orbital-ai-datacenter.vercel.app) &nbsp;·&nbsp; [Components](https://orbital-ai-datacenter.vercel.app/components) · [Satellites](https://orbital-ai-datacenter.vercel.app/station) · [Orbit](https://orbital-ai-datacenter.vercel.app/orbit) · [Rankings](https://orbital-ai-datacenter.vercel.app/optimiser) · [Validation](https://orbital-ai-datacenter.vercel.app/validation) &nbsp;·&nbsp; [Guide](docs/GUIDE.md) · [Model and equations](docs/MODEL.md) &nbsp;·&nbsp; [Français](#en-français)

[![CI](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml/badge.svg)](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-React%20%C2%B7%20three.js-3178c6)
![Python](https://img.shields.io/badge/Python-pymoo%20NSGA--II-3776ab)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

[![Demo: landing page, 3D satellite, 100 MW station, constellation on the globe, optimiser](docs/img/demo.gif)](docs/media/demo.mp4)

<sub>45-second tour. Click for the full-resolution video (MP4).</sub>

</div>

## In 30 seconds

<!--results-->

- **The question.** Frontier AI needs gigawatts. In a dawn-dusk orbit the sun almost never sets and space takes the heat away. So how far can you push an AI datacenter in orbit, and what breaks first?
- **The answer.** A single satellite tops out near **~<!--f:sat_wall_kw-->360<!--/f--> kW**: past that, even eight wings sway slower than the ISS wings (0.06 Hz), then a Falcon 9 cannot lift it. "Never done bigger" (more wing than the ISS, more mass than the ISS) is shown as a marker, never as a wall. A satellite assembled in orbit loses too much time to radiation crashes above ~<!--f:rad_high_mw-->18<!--/f--> MW at <!--f:high_km-->700<!--/f--> km, and becomes too flexible near **~<!--f:ceiling_mw-->63<!--/f--> MW**. Small-satellite swarms **cannot** train a frontier model with ordinary model splitting: the lasers between them are ~<!--f:laser_gap-->90<!--/f-->× too slow. Split by layers with compressed activations (a method measured only on small models so far), a constellation of small satellites becomes possible, though slower and never on the optimiser's front ([MODEL.md](docs/MODEL.md#31-sparseloco-and-the-model-split-in-compressed-pipeline-stages)). With parts that have flown or are announced for flight (the Rubin space module is due to fly in 2027) and no cap from "never done", the best designs are **fleets of assembled satellites of <!--f:pick_mw-->4.3–5.6<!--/f--> MW**: a GPT-6-class model (8T-parameter MoE) in ~<!--f:d60_days-->60<!--/f--> days for ~$<!--f:d60_cost_b-->26<!--/f--> B (<!--f:d60_nodes-->24<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW with DiLoCo), or ~<!--f:d180_days-->180<!--/f--> days for ~$<!--f:d180_cost_b-->8<!--/f--> B (<!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.6<!--/f--> MW). Held to the ISS's size, the same <!--f:h60_days-->60<!--/f-->-day run takes <!--f:h60_nodes-->24<!--/f--> satellites of <!--f:h60_node_mw-->4.7<!--/f--> MW for ~$<!--f:h60_cost_b-->26<!--/f--> B. With flown parts only, the fastest run within $<!--f:budget_b-->100<!--/f--> B takes ~<!--f:flown_fastest_days-->290<!--/f--> days, and a one-year run takes <!--f:f365_nodes-->15<!--/f--> × <!--f:f365_node_mw-->5.8<!--/f--> MW for ~$<!--f:f365_cost_b-->41<!--/f--> B.
- **The work.** Every satellite part with sourced figures and its flight readiness, <!--c:n_models-->14<!--/c--> AI models, <!--c:n_projects-->11<!--/c--> announced projects (<!--c:n_rebuilt-->6<!--/c--> rebuilt from those parts), one physics engine in TypeScript (the reference, running live in the browser) with a Python twin for studies that agrees to 6 decimals, a validation bench against spacecraft that fly, three searches that share one verdict (a grid and NSGA-II in the browser, NSGA-II in Python for the published study), and a 3D app where every part is drawn at its real size and follows each edit live.
- **The sandbox.** Change any part or any global assumption (launch price, solar W/kg, radiation, laser rate…), compare two designs, read the sensitivity of each wall, undo, export to JSON or CSV, send the design to orbit and run its life on the globe. Tour of every page and tool: [docs/GUIDE.md](docs/GUIDE.md).

<!--/results-->

## The site

| Page | What you do there |
| --- | --- |
| [**Components**](https://orbital-ai-datacenter.vercel.app/components) | Every part, its numbers, sources and readiness (TRL, what proves it). Add your own part. |
| [**Satellites**](https://orbital-ai-datacenter.vercel.app/station) | Rebuilt projects and your own designs. Pick each part or leave it on Auto; past one Starship the same builder assembles the design in orbit from modules. Every limit opens its full calculation. |
| [**Orbit**](https://orbital-ai-datacenter.vercel.app/orbit) | Send designs and constellations to orbit, check laser range between groups, and run their life on the globe up to 1 year per second. |
| [**Rankings**](https://orbital-ai-datacenter.vercel.app/optimiser) | Satellites ranked by cost per kWh, with the range each limit allows; the fastest and cheapest training runs for a budget, and the largest model trainable in three months. NSGA-II live and the published study below. |
| [**Validation**](https://orbital-ai-datacenter.vercel.app/validation) | The engine against the ISS, iROSA, Starcloud-1 and Suncatcher M1, gaps shown as they are. |

In **Satellites**, open **Display settings** to pause the orbital pass, change speed (1× to 180×), or drag the timeline. At the default 90×, a 600 km orbit takes about 64 seconds. Reduced motion starts paused. **See eclipse** is available when the selected orbit crosses Earth's shadow.

The pass uses the design's circular orbit, inclination and worst-case solar beta. The display simulates a pass using static Earth imagery and illustrative service lights. The ground can be dark while the spacecraft still sees the Sun. Playback speed has no effect on the engineering calculations.

## What the model finds

<!--results-->

| Question | Answer | Try it |
| --- | --- | --- |
| Mass per kW of compute | ~<!--f:kg_per_kw-->42<!--/f--> kg/kW launched, ~<!--f:l_per_kw-->173<!--/f--> L/kW packed for launch, ~<!--f:m2_per_kw-->8.8<!--/f--> m²/kW deployed (solar wings calibrated on the ISS iROSA) | [Reference satellite](https://orbital-ai-datacenter.vercel.app/station?preset=ref_100kw) |
| What stops one satellite? | **Wing stiffness**: past ~<!--f:sat_wall_kw-->360<!--/f--> kW even eight wings (as many as the ISS) sway slower than 0.06 Hz, the softest large wings ever flown; then a Falcon 9 cannot lift it (~<!--f:f9_mass_kw-->440<!--/f--> kW). Flying more wing than the ISS (past ~<!--f:heritage_kw-->340<!--/f--> kW) is only flagged as beyond heritage | Growth tab |
| Biggest satellite on one Starship | ~<!--f:biggest_mw-->2.3<!--/f--> MW fits in 100 t, but needs ~<!--f:biggest_solar_m2-->17,600<!--/f--> m² of solar wings (~<!--f:biggest_iss_x-->6<!--/f-->× the ISS arrays), and even eight of them are ~<!--f:biggest_wing_x-->2.5<!--/f-->× too soft: it has to be assembled in orbit | [Biggest single satellite](https://orbital-ai-datacenter.vercel.app/station?preset=biggest_starship) |
| Biggest assembled station | ~<!--f:iss_mw-->9.0<!--/f--> MW (ISS-class mass), ~<!--f:rad_high_mw-->18<!--/f--> MW (radiation restarts at <!--f:high_km-->700<!--/f--> km, ~<!--f:rad_low_mw-->140<!--/f--> MW at <!--f:low_km-->420<!--/f--> km), **~<!--f:span_mw-->63<!--/f--> MW** (truss bending mode, ~<!--f:max_span_m-->750<!--/f--> m span). Debris only bites past ~<!--f:debris_mw-->530<!--/f--> MW: a module is lost when a hit brings over 40 J/g | [100 MW station](https://orbital-ai-datacenter.vercel.app/station?preset=station_100mw) |
| Train a GPT-6-class model across <!--f:cs_nodes-->200<!--/f--> small satellites | Impossible: one copy needs ~<!--f:min_gpus-->334<!--/f--> Rubin GPUs, so satellites must split it and need ~<!--f:need_tbps-->28<!--/f--> Tbit/s each; lasers give ~<!--f:have_tbps-->0.3<!--/f--> | [Constellation](https://orbital-ai-datacenter.vercel.app/orbit?preset=constellation_sync) |
| Can the announced projects do it? | Not at <!--f:proj_mw-->30<!--/f--> MW with parts flown or announced: <!--f:proj_verdict-->none of the 4 rebuilt on chips for sale passes (the training window, the lasers or the wings block them)<!--/f--> | [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) |
| Where to fly? | **~<!--f:pick_alt_km-->490–550<!--/f--> km.** Trapped protons crash GPUs every few days; at <!--f:waste6_hi_km-->800<!--/f--> km a <!--f:waste6_mw-->6<!--/f--> MW station loses <!--f:waste6_800_pct-->36<!--/f--> % of its time to restarts, at <!--f:low_km-->420<!--/f--> km <!--f:waste6_420_pct-->6<!--/f--> % | Radiation, below |
| Specialised modules or identical cells? | About the same mass at equal compute (~<!--f:asm_t-->200–220<!--/f--> t for <!--f:asm_mw-->3.4<!--/f--> MW), **if** each compute module berths across from a radiator segment, next to its power segments. Grouped by kind, cables weigh ~<!--f:cable_x-->3<!--/f-->× and cooling lines ~<!--f:pipe_x-->9<!--/f-->× more and the truss goes soft (first mode <!--f:grouped_mhz-->6<!--/f--> mHz, under the 10 mHz floor). With wings held at 0.06 Hz, cells and modules need about the same truss (~<!--f:truss_m-->460–480<!--/f--> m) |  [Assemble](https://orbital-ai-datacenter.vercel.app/station?mode=assembly) |
| How long does it last? | The 100 kW reference flies its 5 years: compute holds at ~<!--f:life_compute_pct-->92<!--/f--> % (eclipse included) until the arrays fall short at <!--f:life_power_years-->5.1<!--/f--> years. Without thrust it would re-enter in ~<!--f:reentry_months-->17<!--/f--> months; Starcloud-1, which has none, in ~<!--f:sc1_reentry_months-->8<!--/f--> | [Orbit](https://orbital-ai-datacenter.vercel.app/orbit?preset=ref_100kw&send=1) |
| Best architecture | **Fleets of assembled satellites of <!--f:pick_mw-->4.3–5.6<!--/f--> MW** (DiLoCo when there are several), with parts flown or announced. GPT-6 class in <!--f:d60_days-->60<!--/f--> days for ~$<!--f:d60_cost_b-->26<!--/f--> B (<!--f:d60_nodes-->24<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW, <!--f:d60_bind-->wings at the 0.06 Hz floor<!--/f-->; under the documented uncertainties <!--f:d60_days_range-->56–91<!--/f--> days, median <!--f:d60_days_p50-->69<!--/f-->, within <!--f:d60_days-->60<!--/f--> days in <!--f:d60_success_pct-->3<!--/f--> % of draws, $<!--f:d60_cost_range-->21–31<!--/f--> B), in <!--f:d180_days-->180<!--/f--> days for ~$<!--f:d180_cost_b-->8<!--/f--> B (<!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.6<!--/f--> MW, <!--f:d180_bind-->lasers binding<!--/f-->). Held to ISS size: <!--f:h_nodes-->8–24<!--/f--> satellites of <!--f:h_mw-->4.2–5.3<!--/f--> MW. Flown parts only: ~<!--f:flown_fastest_days-->290<!--/f--> days at best, and a year takes <!--f:f365_nodes-->15<!--/f--> × <!--f:f365_node_mw-->5.8<!--/f--> MW (~$<!--f:f365_cost_b-->41<!--/f--> B) | [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) |

<!--/results-->

| Every part, sourced | Known projects and your designs |
| --- | --- |
| ![Components](docs/img/components.png) | ![Station gallery](docs/img/gallery.png) |
| **A 150 kW satellite at real scale** | **A 100 MW station of 1,000 docked cells** |
| ![Satellite](docs/img/satellite.png) | ![Station](docs/img/station.png) |
| **200 satellites in orbit: laser links in red are the bottleneck** | **Best design per case** |
| ![Constellation](docs/img/globe.png) | ![Optimiser](docs/img/optimiser.png) |

**Past one Starship V3, the same builder assembles the design in orbit: 1,600 GPUs (4.5 MW) become 8 compute modules on 2 parallel trusses, every part at real size**

![Assembled station](docs/img/assembly.png)

## Architecture

```mermaid
flowchart LR
  subgraph data["data/ · single source of truth"]
    C["catalog.json<br/>components, physics, costs<br/>+ sources + approx flags"]
    P["presets.json<br/>7 scenarios"]
    K["projects.json<br/>11 known projects"]
  end
  subgraph py["engine/ · Python"]
    E1["orbitalsim<br/>orbit · satellite · scenario"]
    O["NSGA-II optimiser<br/>pymoo, 23 variables"]
    CLI["CLI: evaluate · walls ·<br/>explore · optimise · czml"]
  end
  subgraph web["web/ · React + TypeScript"]
    E2["TS engine<br/>same equations"]
    G["grid optimiser<br/>+ multi-group orbits"]
    UI["Landing + 4 tabs<br/>three.js / R3F"]
  end
  C --> E1 & E2
  P --> E1 & E2
  E1 --> O --> F["pareto_frontier.json"] --> UI
  E1 --> R["reference_results.json"] -. "vitest: TS == Python to 1e-6" .-> E2
  K --> E1 & E2
  E2 --> G --> UI
  E2 --> UI
```

- **TypeScript is the reference engine.** It runs every page live, the grid optimiser and the in-browser NSGA-II. The Python package (`engine/`) is its twin for studies: the published Pareto front, CLI and CZML export. Both implement [the same equations](docs/MODEL.md), and a test fails if they drift apart on any preset.
- **One source of truth.** Every figure lives in [`data/catalog.json`](data/catalog.json) with a dated source and an `approx` flag when it is an estimate. Every engine result quoted in this README, the guide and the model is generated from the engine (`npm run figures`), the CLI examples below are checked against the Python CLI, and CI fails on a number that went stale ([how it works](docs/GUIDE.md#figures-in-the-docs)).
- More on the engines, radiation, the bill of materials and the optimisers: [docs/GUIDE.md](docs/GUIDE.md#engines-and-data).

## Stack

| | |
| --- | --- |
| Web | React 19, TypeScript, Vite, three.js / React Three Fiber, postprocessing, Motion |
| Engine | Python 3, NumPy, pymoo (NSGA-II), uv, ruff, pytest |
| Quality | vitest, cross-engine reference test, GitHub Actions |
| Delivery | Vercel (every push to `main` redeploys), Playwright + ffmpeg for the demo media |

## Run it

For the [3D workshop](web/blender/README.md), run `npm run 3d` from `web/` after installing dependencies.

```bash
# Web app
cd web
npm install
npm run dev          # http://localhost:5173 (landing), /components, /station, /orbit, /optimiser
npm test             # engine tests, including TS == Python
npx vite build && npx vite preview & node e2e/smoke.mjs   # every page loads without errors (needs Playwright)

# Python engine
cd engine
uv sync --extra dev --extra optim
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw          # where each limit binds as you grow it
uv run orbitalsim optimise                 # NSGA-II, ~2 min, writes data/pareto_frontier.json
uv run orbitalsim czml constellation_sync > fleet.czml   # open in CesiumJS
uv run pytest

# Screenshots and demo video (Playwright + ffmpeg)
cd showcase
npm install && npx playwright install chromium
npm run all
```

<details>
<summary>Example CLI output</summary>

<!--g:walls_ref_100kw-->
```
$ uv run orbitalsim walls ref_100kw
Growing Reference satellite, 100 kW until each limit binds:
      122 GPUs     0.34 MW  Deployed area vs. heritage  (indicative: soft limit, does not block)
      130 GPUs     0.36 MW  Solar wing stiffness
      158 GPUs     0.44 MW  Launcher mass (Falcon 9 (reusable))
      316 GPUs     0.88 MW  Fairing volume (Falcon 9 (reusable))
    1,261 GPUs     3.53 MW  Radiator wing stiffness
    1,640 GPUs     4.59 MW  Debris impacts (≥1 cm) over lifetime  (indicative: soft limit, does not block)
    9,251 GPUs    25.90 MW  Radiation restarts (marginal compute)
```
<!--/g-->

<!--g:walls_station_100mw-->
```
$ uv run orbitalsim walls station_100mw
Growing Assembled station, 100 MW until each limit binds:
       92 cells    9.02 MW  Assembly experience (ISS mass)  (indicative: soft limit, does not block)
      179 cells   17.54 MW  Radiation restarts (marginal compute)
      639 cells   62.62 MW  Station span (truss bending mode)
    5,375 cells  526.75 MW  Modules lost to debris per year  (indicative: soft limit, does not block)
```
<!--/g-->

</details>

<details>
<summary>What the optimiser says, in detail</summary>

<!--results-->

- **Small-satellite constellations never make the front** for training: the GPT-6-class model does not fit in one satellite, and synchronous training across satellites needs ~<!--f:laser_gap-->90<!--/f-->× the laser bandwidth available. Split in compressed pipeline stages (strategy `pipeline`, extrapolated from tests on small models) they fit within the lasers, and the Rankings tab lists them, but the NSGA-II front still prefers assembled satellites. SparseLoCo (strategy `sparseloco`, far less traffic than DiLoCo) now shares the front with DiLoCo at the same cost.
- **Beyond heritage** (the default since 16 Dec. 2026: "never done bigger" is a marker, not a wall), with parts flown or announced (the default readiness), the front is flat: fleets of mid-size assembled satellites and a few big ones cost within a few % of each other ([assumptions changelog](docs/ASSUMPTIONS-CHANGELOG.md)). The cheapest picks: <!--f:d60_nodes-->24<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW with DiLoCo for <!--f:d60_days-->60<!--/f--> days (~$<!--f:d60_cost_b-->26<!--/f--> B, <!--f:d60_bind-->wings at the 0.06 Hz floor<!--/f-->), <!--f:d100_nodes-->15<!--/f--> × <!--f:d100_node_mw-->4<!--/f--> MW for <!--f:d100_days-->100<!--/f--> days (~$<!--f:d100_cost_b-->15<!--/f--> B, <!--f:d100_bind-->wings at the 0.06 Hz floor<!--/f-->), <!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.6<!--/f--> MW for <!--f:d180_days-->180<!--/f--> days (~$<!--f:d180_cost_b-->8<!--/f--> B; <!--f:d180_days_range-->166–271<!--/f--> days and $<!--f:d180_cost_range-->6–9<!--/f--> B under the documented uncertainties, median <!--f:d180_days_p50-->206<!--/f--> days) and <!--f:d365_nodes-->3<!--/f--> × <!--f:d365_node_mw-->5.3<!--/f--> MW for a year (~$<!--f:d365_cost_b-->4<!--/f--> B). Sized on central values, these picks finish in time in only <!--f:central_success_range-->4–8<!--/f--> % of <!--f:robust_n-->200<!--/f--> shared draws of the uncertain assumptions. The robust pick, the cheapest design that makes it in at least <!--f:robust_threshold_pct-->80<!--/f--> % of them, does not exist for <!--f:d60_days-->60<!--/f--> days (best <!--f:d60_robust_best_pct-->27<!--/f--> %) nor <!--f:d100_days-->100<!--/f--> days (best <!--f:d100_robust_best_pct-->72<!--/f--> %); for <!--f:d180_days-->180<!--/f--> days it is <!--f:d180_robust_nodes-->9<!--/f--> × <!--f:d180_robust_mw-->5.5<!--/f--> MW (~$<!--f:d180_robust_cost_b-->13<!--/f--> B, <!--f:d180_robust_success_pct-->83<!--/f--> %), for a year <!--f:d365_robust_nodes-->6<!--/f--> × <!--f:d365_robust_mw-->5.5<!--/f--> MW (~$<!--f:d365_robust_cost_b-->8<!--/f--> B, <!--f:d365_robust_success_pct-->84<!--/f--> %) ([robust picks](docs/MODEL.md)). The biggest single satellite on the front is ~<!--f:single_mw-->23<!--/f--> MW (~<!--f:single_days-->270<!--/f--> days, ~$<!--f:single_cost_b-->6<!--/f--> B, <!--f:single_bind-->wings at the 0.06 Hz floor<!--/f-->).
- **Within heritage** (no satellite heavier than the ISS, no array bigger than the ISS's: the strict verdict), the winners are always assembled satellites of <!--f:h_mw-->4.2–5.3<!--/f--> MW, as many as the deadline needs: <!--f:h60_nodes-->24<!--/f--> × <!--f:h60_node_mw-->4.7<!--/f--> MW for <!--f:h60_days-->60<!--/f--> days (~$<!--f:h60_cost_b-->26<!--/f--> B, <!--f:h60_bind-->wings at the 0.06 Hz floor<!--/f-->), <!--f:h100_nodes-->12<!--/f--> × <!--f:h100_node_mw-->5.3<!--/f--> MW for <!--f:h100_days-->100<!--/f--> days (~$<!--f:h100_cost_b-->15<!--/f--> B, <!--f:h100_bind-->wings at the 0.06 Hz floor<!--/f-->), <!--f:h180_nodes-->8<!--/f--> × <!--f:h180_node_mw-->4.2<!--/f--> MW for <!--f:h180_days-->180<!--/f--> days (~$<!--f:h180_cost_b-->8<!--/f--> B, <!--f:h180_bind-->lasers binding<!--/f-->). Every pick sits on the GPU wear limit (75 % of the GPUs alive after 5 years): the optimiser trades radiator temperature against a few percent of spare GPUs.
- **With flown parts only** (every part, or its product family, works in orbit today; Starcloud-1's H100 is the only merchant GPU that has flown), no run within $<!--f:budget_b-->100<!--/f--> B ends in under ~<!--f:flown_fastest_days-->290<!--/f--> days (~<!--f:flown_fastest_h_days-->290<!--/f--> within heritage). One year takes <!--f:f365_nodes-->15<!--/f--> × <!--f:f365_node_mw-->5.8<!--/f--> MW (~$<!--f:f365_cost_b-->41<!--/f--> B, <!--f:f365_bind-->lasers binding<!--/f-->), or <!--f:fh365_nodes-->23<!--/f--> × <!--f:fh365_node_mw-->3.7<!--/f--> MW within heritage (~$<!--f:fh365_cost_b-->42<!--/f--> B, <!--f:fh365_bind-->at the ISS mass<!--/f-->).
- **Radiation pulls everything down to ~<!--f:pick_alt_km-->490–550<!--/f--> km.** Each crash rolls the whole synchronous group back to its last checkpoint. The optimiser also adds aluminium around the GPUs and runs the radiators at <!--f:pick_rad_k-->356–357<!--/f--> K (junction <!--f:pick_junction_c-->98–99<!--/f--> °C) with <!--f:pick_spares-->1.1–5<!--/f--> % spare GPUs. It used to run them at 363 K, the hottest the junction allows, until the engine counted GPU deaths: at 105 °C they die ~2× faster and only ~64 % are left after 5 years.
- **Parts by readiness.** Every search takes its parts from one readiness mode: flown, flown or announced (the default; it adds the Rubin space module, due to fly in 2027, and flight hardware not yet flown in this use) or prospective (ground prototypes and design targets). One-sided radiators bolted on the bus are capped by the bus walls (~4 × V^(2/3)), so at station scale every pick flies the ISS deployable panels (14 kg/m², flown); the lighter honeycomb panels, a ground prototype, only enter prospective searches.
- **One verdict, four kinds of limit.** Each limit is a physical relation, a design threshold, a flight-experience marker or a programme constraint, and its kind says in which verdict it blocks ([MODEL.md §17–21](docs/MODEL.md#17-kinds-of-constraint-and-the-two-verdicts-dec-2026)). The grid and both NSGA-II searches call the same verdict, and a training run must end before the first satellite of its fleet retires: no published design trains longer than its fleet lives.
- Cost per MW barely moves across the front (~$<!--f:pick_cost_mw_b-->1.0–1.1<!--/f--> B per useful MW over 20 years, <!--f:pick_vs_ground-->3.8–4.0<!--/f-->× a ground datacenter; radiation adds <!--f:pick_rad_pct-->7–9<!--/f--> %, dead GPUs <!--f:pick_dead_pct-->12–14<!--/f--> %): **architecture decides feasibility and training time, not unit cost**.
- The result hinges on one assumption: that an uncorrectable HBM error crashes the job. If HBM errors could be absorbed in place, stations could fly higher with thinner shields and single stations would grow larger (a what-if, not re-run with the current engine).

<!--/results-->

</details>

<details>
<summary>Radiation vs. altitude</summary>

![Dose and restarts vs. altitude](docs/img/radiation.png)

<!--g:radiation_table-->

| Orbit (dawn-dusk SSO, 10 mm Al) | 400 km | 500 km | 650 km | 800 km | 1,000 km | 1,400 km |
| --- | --- | --- | --- | --- | --- | --- |
| Dose, rad(Si)/year | 26 | 64 | 180 | 400 | 940 | 3,800 |
| Largest useful synchronous station (2.5 kg/GPU) | ~170 MW | ~68 MW | ~24 MW | ~10 MW | ~4.4 MW | ~1.1 MW |

<!--/g-->

More than 90 % of the dose below 1,000 km comes from the South Atlantic Anomaly; above, the orbit enters the inner Van Allen belt. Dose limits a commercial GPU's life (HBM misbehaves from ~2 krad), and single-event effects (one silent corruption per ~17 rad, one uncorrectable HBM error per ~44 rad, measured on a TPU) set how often training restarts. Details in [docs/MODEL.md](docs/MODEL.md#11-radiation).

</details>

## Limits of the model

A first-order engineering model, not a mission design tool: circular orbits, single-law wing stiffness, order-of-magnitude costs, a coarse debris table, static AP8/AE8 belts without cosmic rays or solar flares, and radiation error rates measured on a Google TPU applied to NVIDIA GPUs. Every estimate is flagged in the catalogue and in the UI. See [known simplifications](docs/MODEL.md#known-simplifications).

**Next:** SGP4 propagation with J2 drift and ground-station visibility, CesiumJS view from the CZML export.

## Sources

Turyshev, *arXiv 2604.27197* · Google Project Suncatcher, *arXiv 2511.19468* · NVIDIA Vera Rubin NVL72 space platform · Supermicro GB200 NVL72 datasheet · NASA advanced solar array wing · Tesat SCOT80 · Busek BHT-6000 · EnerSys ABSL · BCG (Aug. 2026) and Bain (Jul. 2026) on orbital datacenter economics · ESA Space Environment Report 2026 · DiLoCo, *arXiv 2311.08105* · Scaling laws for DiLoCo, *arXiv 2503.09799* · NASA AP8/AE8 via IRBEM · NIST PSTAR/ESTAR · Meta, *The Llama 3 herd of models*, arXiv 2407.21783 · Young (1974) on optimal checkpointing. Full list with links in [`data/catalog.json`](data/catalog.json).

The satellite and orbit views use NASA Blue Marble Next Generation, Black Marble 2016 and GEBCO maps at 2048, 4096 or 8192 px. The opening Mediterranean pass adds [regional terrain and weather](web/scripts/make_orbital_maps.mjs) up to 4096 px wide, with illustrative clouds derived from Terra MODIS imagery recorded on 3 July 2024. The textures are served locally. See [asset credits](web/public/textures/ATTRIBUTION.txt) and the [global texture builder](web/scripts/make_earth_textures.py).

The bundled star catalogue comes from [HYG 4.1 by David Nash / Astronexus](https://github.com/astronexus/HYG-Database/tree/main/hyg). Its [filtered, quantised subset](web/scripts/make_stars.py) is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Licence

MIT.

---

## En français

**Jusqu'où peut grandir un data center d'IA en orbite avant qu'une limite physique ne l'arrête ?** [Démo en ligne](https://orbital-ai-datacenter.vercel.app).

Le site tient en cinq pages. **Composants** : chaque pièce, ses chiffres, ses sources et sa maturité (TRL), et vos pièces sur mesure. **Satellites** : les projets annoncés reconstruits et vos designs ; au-delà d'un Starship, le même constructeur assemble le design en orbite. **Orbite** : on y envoie designs et constellations et on fait tourner leur vie sur le globe. **Classements** : les satellites classés en €/kWh avec la plage permise par chaque limite, le run le plus rapide et le moins cher pour un budget, le plus gros modèle entraînable en trois mois. **Validation** : le moteur face à de vrais engins. C'est un bac à sable : hypothèses globales en curseurs, comparaison A/B, sensibilité de chaque mur, annuler, export JSON/CSV. Visite complète : [docs/GUIDE.md](docs/GUIDE.md).

<!--results-->

**Résultats.** Environ <!--f:kg_per_kw_fr-->42<!--/f--> kg par kW de calcul. Un satellite seul bute vers <!--f:sat_wall_kw_fr-->360<!--/f--> kW sur la rigidité des ailes : même avec huit ailes (comme l'ISS), elles oscillent plus lentement que 0,06 Hz, les plus souples jamais pilotées ; puis un Falcon 9 ne peut plus le lancer. « Jamais fait plus gros » (plus d'ailes ou plus de masse que l'ISS) est affiché comme repère, jamais comme mur. Un satellite assemblé devient trop souple vers <!--f:ceiling_mw_fr-->63<!--/f--> MW. Les radiations (ceintures de Van Allen, anomalie de l'Atlantique Sud) font planter les GPU : à <!--f:high_km_fr-->700<!--/f--> km, une grande station plafonne vers <!--f:rad_high_mw_fr-->18<!--/f--> MW à cause des redémarrages, et les meilleurs designs volent vers <!--f:pick_alt_km_fr-->490–550<!--/f--> km. Une constellation de petits satellites ne peut pas entraîner un modèle classe GPT-6 (8T paramètres, MoE) en le découpant de façon classique : une copie demande ~<!--f:min_gpus_fr-->334<!--/f--> GPU Rubin, et les liens laser sont environ <!--f:laser_gap_fr-->90<!--/f--> fois trop lents pour la répartir. Découpé par couches avec des activations compressées (méthode mesurée seulement sur de petits modèles), elle devient possible, mais plus lente. Avec des pièces qui ont volé ou sont annoncées pour le vol (le module spatial Rubin doit voler en 2027) et sans plafond « jamais fait », les meilleurs designs sont **des flottes de satellites assemblés de <!--f:pick_mw_fr-->4,3–5,6<!--/f--> MW** : environ <!--f:d60_days_fr-->60<!--/f--> jours pour ~<!--f:d60_cost_b_fr-->26<!--/f--> milliards de dollars (<!--f:d60_nodes_fr-->24<!--/f--> × <!--f:d60_node_mw_fr-->4,7<!--/f--> MW avec DiLoCo, <!--f:d60_bind_fr-->ailes au plancher de 0,06 Hz<!--/f--> ; sous les incertitudes documentées, <!--f:d60_days_range_fr-->56–91<!--/f--> jours, médiane <!--f:d60_days_p50_fr-->69<!--/f-->, en <!--f:d60_days_fr-->60<!--/f--> jours dans <!--f:d60_success_pct_fr-->3<!--/f--> % des tirages), ou <!--f:d180_days_fr-->180<!--/f--> jours pour ~<!--f:d180_cost_b_fr-->8<!--/f--> milliards (<!--f:d180_nodes_fr-->6<!--/f--> × <!--f:d180_node_mw_fr-->5,6<!--/f--> MW, <!--f:d180_bind_fr-->lasers à saturation<!--/f-->). Dimensionnés sur les valeurs centrales, ces choix ne finissent à temps que dans <!--f:central_success_range_fr-->4–8<!--/f--> % des tirages ; aucun design n'atteint <!--f:robust_threshold_pct_fr-->80<!--/f--> % en <!--f:d60_days_fr-->60<!--/f--> jours (au mieux <!--f:d60_robust_best_pct_fr-->27<!--/f--> %), et le choix robuste pour <!--f:d180_days_fr-->180<!--/f--> jours est <!--f:d180_robust_nodes_fr-->9<!--/f--> × <!--f:d180_robust_mw_fr-->5,5<!--/f--> MW pour ~<!--f:d180_robust_cost_b_fr-->13<!--/f--> milliards (<!--f:d180_robust_success_pct_fr-->83<!--/f--> %). En restant à la taille de l'ISS, il faudrait <!--f:h60_nodes_fr-->24<!--/f--> satellites de <!--f:h60_node_mw_fr-->4,7<!--/f--> MW pour ~<!--f:h60_cost_b_fr-->26<!--/f--> milliards. Avec des pièces qui ont toutes volé, aucun entraînement dans un budget de <!--f:budget_b_fr-->100<!--/f--> milliards ne dure moins de ~<!--f:flown_fastest_days_fr-->290<!--/f--> jours, et un an demande <!--f:f365_nodes_fr-->15<!--/f--> × <!--f:f365_node_mw_fr-->5,8<!--/f--> MW pour ~<!--f:f365_cost_b_fr-->41<!--/f--> milliards. Chaque limite a un type (relation physique, seuil de conception, repère d'expérience en vol, contrainte de programme), les trois recherches appliquent le même verdict, et un entraînement doit finir avant le retrait du premier satellite de sa flotte.

<!--/results-->

**Le site.** La page Validation compare le moteur à de vrais engins (ISS, iROSA, Starcloud-1, Suncatcher) ; dans l'onglet Satellites, tout est un satellite : un design trop gros pour un seul Starship V3 (masse, volume, ou ailes trop souples même à 8) devient automatiquement un satellite assemblé en orbite en plusieurs lancements, sur une ou plusieurs poutres parallèles, avec les mêmes réglages ; il est monté à partir de modules différents (calcul, énergie, radiateurs, cœur) reliés par de vrais câbles et tuyaux, avec centre de masse, rigidité et efforts d'amarrage, le tout en 3D à taille réelle (baies NVL72, panneaux, réservoirs, propulseurs, terminaux laser, poutre en treillis) qui suit chaque modification sans bouger la caméra, et la page Orbite fait voler un design minute par minute (éclipse, batterie, température) puis sur toute sa vie (usure, dose, ergol, débris, rentrée).

**Méthode.** Toutes les valeurs viennent de `data/catalog.json`, avec leurs sources et un drapeau « approx. » pour les estimations. Les équations sont dans `docs/MODEL.md`. Le moteur de référence est en TypeScript (navigateur, optimiseurs) ; son jumeau Python sert aux études (front de Pareto publié), et un test vérifie qu'ils donnent les mêmes résultats à 6 décimales.

**Construit avec l'IA.** La question, le périmètre et les décisions sont les miens ; Claude (Anthropic) a servi d'assistant de recherche et de binôme de programmation, de la revue de littérature au déploiement, en passant par les tests et la vidéo de démo générée par script.
