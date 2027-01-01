# Guide to the site

The [README](../README.md) gives the answer in 30 seconds. This page walks through each page of the site, the sandbox tools, how the engines fit together and how the project was built.

## Landing page and tabs

The [landing page](https://orbital-ai-datacenter.vercel.app) tells the story in one scroll: the live globe with a <!--f:cs_nodes-->200<!--/f-->-satellite constellation, the four headline figures, the two ways to build (one launch or assembled in orbit), the three findings, the answer design, every model trained on it, the four tools and the method. The globe shows up with the page: it uses a light 2048 px NASA Earth and a shader without the close-up noise, so nothing stalls while the title animates.

![Landing page](img/hero.webp)

| Tab | What it does |
| --- | --- |
| [**Components**](https://orbital-ai-datacenter.vercel.app/components) | Every part a satellite needs, with its numbers, notes and sources: <!--c:n_gpus-->7<!--/c--> accelerators, hosts, solar arrays, radiators, batteries, PMAD, attitude control, avionics, lasers, ground links, thrusters, launchers, and the <!--c:n_models-->14<!--/c--> AI models to train. Each part shows its readiness: whether it has flown, its TRL and what proves it, with dated sources. Add your own custom part in any group: name it and set every figure, prefilled with the group's most advanced part; the builder and the engine then use it like any other (saved in your browser). |
| [**Satellites**](https://orbital-ai-datacenter.vercel.app/station) | The announced projects (SpaceX AI1, Starcloud, Google Suncatcher, Galactic Brain, Three-Body, Axiom, Chenguang…) with what was published and our rebuild, the reference architectures, and your own designs. Open any of them to choose each part and its quantity, or leave it on Auto. |
| [**Orbit**](https://orbital-ai-datacenter.vercel.app/orbit) | One 3D page for everything in orbit. Send a satellite or a constellation from the builder (it gets a name from what matters: power, GPUs, mass, span, nodes and planes), add or remove groups in one click, choose the number of orbital planes and the satellites per plane separately (or a quick pick, or a tight formation), with a line that says how far the nearest neighbour is and whether the lasers reach it, then run the mission through time on the globe at ×60 up to 1 year per second: compute, limits and events (wings fading, battery, dose, propellant, re-entry) follow the clock, and a group that fails turns amber or disappears. Zoom in to see the satellites, or ride along with one (magnifier button) and orbit around it at real size. The Training tab checks laser range inside and between groups and how fast the linked groups train together. A design assembled in orbit stays a set of modules here, so it trains as fast as in the builder. |
| [**Rankings**](https://orbital-ai-datacenter.vercel.app/optimiser) | Each limit of a satellite turned into the range of sizes it allows, for every combination of parts of one readiness mode; inside that band, the settings and size with the cheapest kWh. Satellites ranked by cost per kWh against the ground; then, for a budget, the fastest training run, the cheapest run within six months and the largest model trainable in three months. Euros on the French page. NSGA-II live and the published study are folded below. See [MODEL §30](MODEL.md#30-limits-as-ranges-and-the-rankings-tab). |
| **3D** | Every 3D view shows its frame rate and has four graphics levels (Low, Mid, High, Ultra): pixel ratio, bloom and anti-aliasing, sun shadows, 4K Earth with relief and fine detail, star count. Your choice is kept; until you pick one, the level steps down by itself if the frame rate drops. Changing it never moves the camera. In the satellite and station views, the mouse and keyboard work like a 3D editor: left drag turns, middle drag moves, the wheel zooms toward the cursor, double-click centres on a part, and holding the right button flies (the mouse aims, ZQSD / WASD move, A/E or Q/E go down and up, Shift goes faster). |
| [**Validation**](https://orbital-ai-datacenter.vercel.app/validation) | The engine recomputes spacecraft that really fly (ISS radiators and iROSA wings, Starcloud-1, Suncatcher M1) and sets each result against the measurement. Gaps are shown, not tuned away. |


## Sandbox tools

| Tool | Where | What it does |
| --- | --- | --- |
| **Model to train** | Header | One choice for the whole site: the builder, Orbit and the optimiser all train the same model. A shared design link brings its own. |
| **Assumptions** | Header (sliders icon) | Nine global assumptions on log sliders, each with its plausible band: launch price, solar W/kg, wing stiffness, radiator mass, GPU price, radiation upsets, laser rate, MFU, debris flux. They apply to every app page; the landing page and Validation keep the published figures. |
| **Your design everywhere** | Satellites, Orbit, Optimiser | The design being built is kept between visits; the optimiser places it among the best designs of each case. |
| **Undo, redo, export** | Builder toolbar | Ctrl+Z / Ctrl+Shift+Z, JSON download and import, CSV of the figures. |
| **Compare** | Results panel | Pin a design as A, keep editing, read every figure A vs B with the winner and the % gap. |
| **Range** | Results panel, landing page | Under the verdict, the documented uncertainties redrawn (500 draws, seed shown, New draw button): today's value, P5–P95 and median of the training time, cost and time lost to radiation, and of a single satellite's first wall (100 draws, filled in while you read); the knobs that drive each, with their sign; the share of draws that pass; and next to the verdict, how often the binding limit is exceeded and which assumptions move it. A frequency under these ranges, not a probability. The landing page gives the same for the 60-day answer: <!--f:d60_days_range-->56–91<!--/f--> days (median <!--f:d60_days_p50-->69<!--/f-->), on time in <!--f:d60_success_pct-->3<!--/f--> % of draws. |
| **Sensitivity** | Growth tab | Tornado of the first wall, the cost vs a ground datacenter and kg/kW over each assumption's plausible range. |
| **Checked against reality** | Every limit sheet and part | Where a validation benchmark covers a limit or a part, its sheet shows the measured case and the gap. |
| **Live NSGA-II** | Optimiser | The same search as the published study, in a Web Worker, drawn generation by generation; every design of the front opens in the builder. |
| **Walls vs altitude** | Landing page | Drag the altitude to see each wall of an assembled satellite move, and which one sets the ceiling. |

## Engines and data

<!--results-->

- **One source of truth.** Every figure lives in [`data/catalog.json`](../data/catalog.json) with its source (NVIDIA, Supermicro, NASA, Tesat, Busek, EnerSys, Google Suncatcher, BCG, ESA…) and an `approx` flag when it is an estimate. The UI shows those flags next to each limit.
- **Two engines, one model.** The browser needs instant feedback, studies need Python. Both implement [the same equations](MODEL.md); a test fails if they drift apart on any preset.
- **Tested against the research.** Python tests hold the engine inside bands taken from the research (mass per kW, radiator area, the first walls of a satellite and of a station, GPUs per replica). Today it gives ~<!--f:kg_per_kw-->42<!--/f--> kg/kW and ~<!--f:rad_m2_per_kw-->1.2<!--/f--> m² of radiator per kW for the reference satellite, a first wall at ~<!--f:sat_wall_kw-->360<!--/f--> kW for one satellite, ~<!--f:iss_mw-->9.0<!--/f--> MW (ISS mass, a marker) and ~<!--f:span_mw-->63<!--/f--> MW (span) for a station, and ~<!--f:min_gpus-->334<!--/f--> Rubin GPUs per GPT-6-class replica.
- **Growth walls by bisection.** The engine grows a design (GPUs per satellite, or cells per station) and finds where each limit that tightens with size binds: launcher mass and fairing, wing and radiator stiffness, GPU junction temperature, radiation dose and restarts, debris, laser bandwidth and range, propellant, assembly heritage. Programme limits (launch cadence, budget, training window) are checked on each design but are not walls.
- **Radiation.** Trapped protons and electrons (NASA AP8/AE8 via IRBEM) averaged over the orbit, dose behind aluminium, single-event error rates measured by Google on TPUs, and the time lost to restarts with optimal checkpointing (Young), calibrated on Meta's Llama 3 failure log. Checked against Suncatcher: <!--f:dose_650-->180<!--/f--> vs. 150 rad/year at 650 km.
- **Bill of materials.** Each satellite is a list of parts. Solar array, battery, radiator area and attitude-control units are sized automatically or set by hand, and a part set too small shows up as a limit (supply, battery energy, momentum, junction temperature).
- **Three searches, one verdict.** In the browser, a grid tries every combination of catalogue parts for each case and ranks the passing designs by the ratio you pick, and NSGA-II runs live in a Web Worker. Offline, NSGA-II in Python searches whole architectures (satellite or station, GPU, cell size, wings, radiators, shielding, lasers, launcher, power electronics, thrusters, altitude, orbit, number of nodes, layout, DiLoCo or synchronous, spares, servicing) for the Pareto front of cost, training time and margin to the walls, then the cheapest design for each deadline, up to a year, is polished by a single-objective GA. All three take their parts from one readiness mode and call the same verdict: every limit has a kind (physical relation, design threshold, flight-experience marker, programme) that says where it blocks, and a training run must end before the first satellite of its fleet retires ([MODEL.md §17–21](MODEL.md#17-kinds-of-constraint-and-the-two-verdicts-dec-2026)).

<!--/results-->

### Figures in the docs

Every result of the engine quoted in the [README](../README.md), this guide and [MODEL.md](MODEL.md) is written by the engine, not by hand:

- **Markers.** A figure sits between `<!--f:key-->` and `<!--/f-->` (a `key_fr` twin gives the French notation), a catalogue count between `<!--c:key-->` and `<!--/c-->`, and whole tables or CLI outputs between `<!--g:name-->` and `<!--/g-->` lines. The values come from [`web/src/site/docFigures.ts`](../web/src/site/docFigures.ts): the reference satellite, the station presets, the published optimiser front (`data/pareto_frontier.json`), the life simulation, the assembly presets and the validation bench.
- **Add a figure.** Compute it in `docFigures()` with `put("my_key", value, digits)` (or `range`, or `text` for a phrase), put the pair `<!--f:my_key-->` and `<!--/f-->` around the figure in the text, then run `npm run figures` in `web/`: it rewrites every marker in the three files. A marker whose key does not exist fails the test.
- **Results sections.** Paragraphs and tables that report engine results sit between `<!--results-->` and `<!--/results-->`. There, every number must be inside a marker, or listed in `ALLOW` in [`web/src/site/figures.test.ts`](../web/src/site/figures.test.ts) with its reason (a catalogue input, a name, a date, a figure kept as history). A number typed by hand fails the test, and an allowed phrase that is no longer used fails too.
- **What CI checks.** `npx vitest run` (in `web/`) fails if a marker no longer matches the engine (`npm run figures` fixes it) or a results section quotes a stray number. `uv run pytest` (in `engine/`) runs `orbitalsim walls` for the presets shown in the README and fails if the README's example output differs from what the Python CLI prints, and checks the NSGA-II variable count quoted in MODEL.md, and the counts in the README's architecture diagram (a mermaid block, where markers cannot go), against the Python data.
- **Not generated.** Catalogue inputs (stiffness floor, ISS mass and area, prices), dated history (before/after tables of past reviews, MODEL.md §16-21) and the orders of magnitude used to explain an equation stay as typed: they do not move with the engine.


## How it was built

This project is also an experiment in building with AI, end to end. The question, the scope and every decision are mine; [Claude](https://claude.ai) (Anthropic) did the literature review and wrote almost all of the code ([who did what](../README.md#who-did-what)):

1. **Research.** A literature review of orbital compute (Google Suncatcher, Turyshev, NVIDIA, BCG, Bain, ESA) became a sourced catalogue, with every estimate flagged.
2. **Model first.** Equations written down in [`MODEL.md`](MODEL.md) before code, then checked against the published orders of magnitude.
3. **Two engines, cross-checked.** Python for studies, TypeScript for the browser, held together by a test.
4. **Search, not guess.** The final architecture comes out of a multi-objective optimiser, not from intuition.
5. **Ship it.** CI on every pull request, automatic deploys to Vercel, scripted screenshots and demo video ([`showcase/`](../showcase/)).

