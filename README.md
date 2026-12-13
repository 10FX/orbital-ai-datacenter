<div align="center">

# Orbital AI Datacenter

**How big can an AI datacenter in orbit get before physics says no?**

An open-source simulator that models every part of an AI satellite, rebuilds the projects announced so far, lets you design your own satellites and stations, fly them together in orbit, and searches every combination of today's technology for the best way to train a frontier model in space.

[**Live demo →**](https://orbital-ai-datacenter.vercel.app) &nbsp;·&nbsp; [Components](https://orbital-ai-datacenter.vercel.app/components) · [Satellites](https://orbital-ai-datacenter.vercel.app/station) · [Orbit](https://orbital-ai-datacenter.vercel.app/orbit) · [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) · [Assemble](https://orbital-ai-datacenter.vercel.app/station?mode=assembly) · [Validation](https://orbital-ai-datacenter.vercel.app/validation) &nbsp;·&nbsp; [Model and equations](docs/MODEL.md) &nbsp;·&nbsp; [Français](#en-français)

[![CI](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml/badge.svg)](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-React%20%C2%B7%20three.js-3178c6)
![Python](https://img.shields.io/badge/Python-pymoo%20NSGA--II-3776ab)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

[![Demo: landing page, 3D satellite, 100 MW station, constellation on the globe, optimiser](docs/img/demo.gif)](docs/media/demo.mp4)

<sub>45-second tour. Click for the full-resolution video (MP4).</sub>

</div>

## In 30 seconds

- **The question.** Frontier AI needs gigawatts. In a dawn-dusk orbit the sun almost never sets and space takes the heat away. So how far can you push an AI datacenter in orbit, and what breaks first?
- **The answer.** A single satellite tops out near **~<!--f:sat_wall_kw-->140<!--/f--> kW** (its solar wings get too floppy, not the rocket). A satellite assembled in orbit leaves ISS experience at **~<!--f:iss_mw-->9<!--/f--> MW**, loses too much time to radiation crashes above ~<!--f:rad_high_mw-->18<!--/f--> MW at <!--f:high_km-->700<!--/f--> km, and becomes too flexible near **~<!--f:ceiling_mw-->72<!--/f--> MW**. Small-satellite swarms **cannot** train a frontier model: the lasers between them are ~<!--f:laser_gap-->70<!--/f-->× too slow. With parts that have flown, the designs that pass are **assembled satellites of 5–6 MW trained with DiLoCo**: a GPT-6-class model (8T-parameter MoE) in ~<!--f:d60_days-->60<!--/f--> days for ~$<!--f:d60_cost_b-->26<!--/f--> B (<!--f:d60_nodes-->25<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW), or ~<!--f:d180_days-->180<!--/f--> days for ~$<!--f:d180_cost_b-->8<!--/f--> B (<!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.9<!--/f--> MW).
- **The work.** Every satellite part modelled with sourced figures (accelerators and their hosts, solar arrays, radiators, thermal loop, batteries, power conditioning, attitude control, avionics, lasers, ground links, propulsion), the 11 top open-weights models of the Artificial Analysis index (Kimi K3.1 Pro, Amazon Ergo, Tencent Hy4, Ling 3.2 Flash, DeepSeek V4.1 Flash, Inkling 2 Small, Mistral Large 4, Qwen4, K2 Horizon, Beam 1.0, Nemotron 3.5 Super) plus speculative GPT-6 and Claude Fable 5 classes and a next-frontier projection, 11 known projects rebuilt from those parts, a physics engine written twice (TypeScript for the browser, Python for studies) that agree to 6 decimals, a grid optimiser and an NSGA-II optimiser, an interactive 3D app where every part (NVL72 racks and their trays, radiator panels, roll-out wings, tanks, thrusters, laser terminals, truss, cables and ammonia lines) is drawn at its real size and follows each edit live, CI on every push, and a live site.

## Landing page and four tabs

The [landing page](https://orbital-ai-datacenter.vercel.app) tells the story in one scroll: the live globe with a 200-satellite constellation, the four headline figures, the two ways to build (one launch or assembled in orbit), the three findings, the answer design, every model trained on it, the four tools and the method. The globe shows up with the page: it uses a light 2048 px NASA Earth and a shader without the close-up noise, so nothing stalls while the title animates.

![Landing page](docs/img/hero.png)

| Tab | What it does |
| --- | --- |
| [**Components**](https://orbital-ai-datacenter.vercel.app/components) | Every part a satellite needs, with its numbers, notes and sources: 7 accelerators, hosts, solar arrays, radiators, batteries, PMAD, attitude control, avionics, lasers, ground links, thrusters, launchers, and the 7 latest AI models. Each part shows its readiness: whether it has flown, its TRL and what proves it, with dated sources. Add your own custom part in any group: name it and set every figure, prefilled with the group's most advanced part; the builder and the engine then use it like any other (saved in your browser). |
| [**Station**](https://orbital-ai-datacenter.vercel.app/station) | The announced projects (SpaceX AI1, Starcloud, Google Suncatcher, Galactic Brain, Three-Body, Axiom, Chenguang…) with what was published and our rebuild, the reference architectures, and your own designs. Open any of them to choose each part and its quantity, or leave it on Auto. |
| [**Orbit**](https://orbital-ai-datacenter.vercel.app/orbit) | One 3D page for everything in orbit. Send a satellite or a constellation from the builder (it gets a name from what matters: power, GPUs, mass, span, nodes and planes), add or remove groups in one click, choose the number of orbital planes and the satellites per plane separately (or a quick pick, or a tight formation), with a line that says how far the nearest neighbour is and whether the lasers reach it, then run the mission through time on the globe at ×60 up to 1 year per second: compute, limits and events (wings fading, battery, dose, propellant, re-entry) follow the clock, and a group that fails turns amber or disappears. Zoom in to see the satellites, or ride along with one (magnifier button) and orbit around it at real size. The Training tab checks laser range inside and between groups and how fast the linked groups train together. A design assembled in orbit stays a set of modules here, so it trains as fast as in the builder. |
| [**Optimiser**](https://orbital-ai-datacenter.vercel.app/optimiser) | Every combination of catalogue parts for five cases (constellation + DiLoCo, synchronous constellation, tight formation, one station, several stations + DiLoCo), all sized to the same fleet power. Best design per case for training time, cost per run, kW per dollar or kg per kW, the known projects at the same scale, and the fastest run for each model. |
| **3D** | Every 3D view shows its frame rate and has four graphics levels (Low, Mid, High, Ultra): pixel ratio, bloom and anti-aliasing, sun shadows, 4K Earth with relief and fine detail, star count. Your choice is kept; until you pick one, the level steps down by itself if the frame rate drops. Changing it never moves the camera. In the satellite and station views, the mouse and keyboard work like a 3D editor: left drag turns, middle drag moves, the wheel zooms toward the cursor, double-click centres on a part, and holding the right button flies (the mouse aims, ZQSD / WASD move, A/E or Q/E go down and up, Shift goes faster). |
| [**Validation**](https://orbital-ai-datacenter.vercel.app/validation) | The engine recomputes spacecraft that really fly (ISS radiators and iROSA wings, Starcloud-1, Suncatcher M1) and sets each result against the measurement. Gaps are shown, not tuned away. |

## What the model finds

| Question | Answer | Try it |
| --- | --- | --- |
| Mass per kW of compute | ~<!--f:kg_per_kw-->41<!--/f--> kg/kW launched, ~167 L/kW stowed, ~8.7 m²/kW deployed (solar wings calibrated on the ISS iROSA) | [Reference satellite](https://orbital-ai-datacenter.vercel.app/station?preset=ref_100kw) |
| What stops one satellite? | Not the launcher: the **stiffness of the solar wings**, ~<!--f:sat_wall_kw-->140<!--/f--> kW with two wings | Growth tab |
| Biggest satellite on one Starship | ~2.3 MW fits in 100 t, but needs ~17,600 m² of solar wings (~7× the ISS) | [Biggest single satellite](https://orbital-ai-datacenter.vercel.app/station?preset=biggest_starship) |
| Biggest assembled station | ~<!--f:iss_mw-->9<!--/f--> MW (ISS-class mass), ~<!--f:rad_high_mw-->18<!--/f--> MW (radiation restarts at <!--f:high_km-->700<!--/f--> km, ~<!--f:rad_low_mw-->140<!--/f--> MW at 420 km), **~<!--f:span_mw-->72<!--/f--> MW** (rigidity, ~800 m span). Debris only bites past ~<!--f:debris_mw-->530<!--/f--> MW: a module is lost when a hit brings over 40 J/g | [100 MW station](https://orbital-ai-datacenter.vercel.app/station?preset=station_100mw) |
| Train a GPT-6-class model across 200 small satellites | Impossible: one copy needs ~<!--f:min_gpus-->334<!--/f--> Rubin GPUs, so satellites must split it and need ~<!--f:need_tbps-->28<!--/f--> Tbit/s each; lasers give ~<!--f:have_tbps-->0.4<!--/f--> | [Constellation](https://orbital-ai-datacenter.vercel.app/orbit?preset=constellation_sync) |
| Can the announced projects do it? | Not at 30 MW with today's parts: their satellites are too small to hold a frontier model, so the lasers or the wings block them | [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) |
| Where to fly? | **~500 km.** Trapped protons crash GPUs every few days; at 800 km a 6 MW station loses half its time to restarts, at 420 km under 10 % | Radiation, below |
| Specialised modules or identical cells? | About the same mass at equal compute (~265–280 t for 4.5 MW), **if** each compute module berths across from a radiator segment, next to a power segment. Grouped by kind, cables weigh ~3× and cooling lines ~11× more and the truss goes soft (first mode 5.8 mHz, under the 10 mHz floor). Cells need a longer truss (~770 m vs 499 m): their radiators open along it |  [Assemble](https://orbital-ai-datacenter.vercel.app/station?mode=assembly) |
| How long does it last? | The 100 kW reference flies its 5 years: compute holds at ~92 % (eclipse included) until the arrays fall short at 5.1 years. Without thrust it would re-enter in ~15 months; Starcloud-1, which has none, in ~6 | [Orbit](https://orbital-ai-datacenter.vercel.app/orbit?preset=ref_100kw&send=1) |
| Best architecture | **6–25 assembled satellites of 5–6 MW + DiLoCo.** GPT-6 class in <!--f:d60_days-->60<!--/f--> days for ~$<!--f:d60_cost_b-->26<!--/f--> B (<!--f:d60_nodes-->25<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW, lasers binding), in <!--f:d180_days-->180<!--/f--> days for ~$<!--f:d180_cost_b-->8<!--/f--> B (<!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.9<!--/f--> MW) | [Optimiser](https://orbital-ai-datacenter.vercel.app/optimiser) |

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
    O["NSGA-II optimiser<br/>pymoo, 19 variables"]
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

- **One source of truth.** Every figure lives in [`data/catalog.json`](data/catalog.json) with its source (NVIDIA, Supermicro, NASA, Tesat, Busek, EnerSys, Google Suncatcher, BCG, ESA…) and an `approx` flag when it is an estimate. The UI shows those flags next to each limit.
- **Two engines, one model.** The browser needs instant feedback, studies need Python. Both implement [the same equations](docs/MODEL.md); a test fails if they drift apart on any preset.
- **Tested against the research.** Python tests assert the published orders of magnitude (~40 kg/kW, ~1 m² of radiator per kW at 350 K, the ~140 kW / ~10 MW / ~70 MW walls, ~334 Rubin GPUs per GPT-6-class replica).
- **Growth walls by bisection.** The engine grows a design (GPUs per satellite, or cells per station) and finds where each of ~15 physical limits binds: launcher mass and fairing, wing and radiator stiffness, GPU junction temperature, radiation dose and restarts, debris, laser bandwidth and range, propellant, launch cadence, assembly heritage.
- **Radiation.** Trapped protons and electrons (NASA AP8/AE8 via IRBEM) averaged over the orbit, dose behind aluminium, single-event error rates measured by Google on TPUs, and the time lost to restarts with optimal checkpointing (Young), calibrated on Meta's Llama 3 failure log. Checked against Suncatcher: 180 vs. 150 rad/year at 650 km.
- **Bill of materials.** Each satellite is a list of parts. Solar array, battery, radiator area and attitude-control units are sized automatically or set by hand, and a part set too small shows up as a limit (supply, battery energy, momentum, junction temperature).
- **Two optimisers.** In the browser, a grid tries every combination of catalogue parts for each case and ranks the passing designs by the ratio you pick. Offline, NSGA-II searches whole architectures (satellite or station, GPU, cell size, wings, radiators, shielding, lasers, launcher, altitude, orbit, number of nodes, layout, DiLoCo or synchronous) for the Pareto front of cost, training time and margin to the walls, then each deadline is polished by a single-objective GA.

## How it was built

This project is also an experiment in building with AI, end to end. The question, the scope and every decision are mine; [Claude](https://claude.ai) (Anthropic) worked as research assistant and pair programmer:

1. **Research.** A literature review of orbital compute (Google Suncatcher, Turyshev, NVIDIA, BCG, Bain, ESA) became a sourced catalogue, with every estimate flagged.
2. **Model first.** Equations written down in [`docs/MODEL.md`](docs/MODEL.md) before code, then checked against the published orders of magnitude.
3. **Two engines, cross-checked.** Python for studies, TypeScript for the browser, held together by a test.
4. **Search, not guess.** The final architecture comes out of a multi-objective optimiser, not from intuition.
5. **Ship it.** CI on every pull request, automatic deploys to Vercel, scripted screenshots and demo video ([`showcase/`](showcase/)).

## Stack

| | |
| --- | --- |
| Web | React 19, TypeScript, Vite, three.js / React Three Fiber, postprocessing, Motion |
| Engine | Python 3, NumPy, pymoo (NSGA-II), uv, ruff, pytest |
| Quality | vitest, cross-engine reference test, GitHub Actions |
| Delivery | Vercel (every push to `main` redeploys), Playwright + ffmpeg for the demo media |

## Run it

```bash
# Web app
cd web
npm install
npm run dev          # http://localhost:5173 (landing), /components, /station, /orbit, /optimiser
npm test             # engine tests, including TS == Python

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

```
$ uv run orbitalsim walls ref_100kw
Growing Reference satellite, 100 kW until each limit binds:
       49 GPUs     0.14 MW  Solar wing stiffness
      123 GPUs     0.34 MW  Deployed area vs. heritage
      159 GPUs     0.45 MW  Launcher mass (Falcon 9 (reusable))
      206 GPUs     0.58 MW  Debris impacts (1–10 cm) over lifetime
      320 GPUs     0.90 MW  Fairing volume (Falcon 9 (reusable))
      522 GPUs     1.46 MW  Radiator wing stiffness
```

```
$ uv run orbitalsim walls station_100mw
Growing Assembled station, 100 MW until each limit binds:
       93 cells    9.11 MW  Assembly experience (ISS mass)
      164 cells   16.07 MW  Station debris impacts per year
      179 cells   17.54 MW  Radiation restarts (marginal compute)
      738 cells   72.32 MW  Station span (rigidity, attitude)
```

</details>

<details>
<summary>What the optimiser says, in detail</summary>

- **Small-satellite constellations never make the front** for training: the GPT-6-class model does not fit in one satellite, and synchronous training across satellites needs ~100× the laser bandwidth available.
- **Within heritage** (no station heavier than the ISS, no array bigger than the ISS's), the winners are always assembled satellites of 5–6 MW, as many as the deadline needs: <!--f:d60_nodes-->25<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW for <!--f:d60_days-->60<!--/f--> days (~$<!--f:d60_cost_b-->26<!--/f--> B, where each node's ~1.4 Tbit/s of 4-bit outer gradients starts to bind), 11 × 6.2 MW for 100 days (~$14 B), <!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.9<!--/f--> MW for <!--f:d180_days-->180<!--/f--> days (~$<!--f:d180_cost_b-->8<!--/f--> B). The ISS mass and the ISS array area bind together.
- **Beyond heritage**, a few big stations win: 5 × 21 MW for 60 days, 3 × 20 MW for 100 days, and a single 33 MW station for 180 days. The biggest single station on the front is ~68 MW (~90 days); radiation restarts keep it from growing further.
- **Radiation pulls everything down to ~490–555 km.** Each crash rolls the whole synchronous group back to its last checkpoint. The optimiser also adds 25–80 mm of aluminium around the GPUs and runs the radiators at 363 K, the hottest the GPU junction allows.
- **Only flown parts in the search.** The optimiser reads each part's readiness from the catalogue and only uses TRL 7+ radiators, lasers and launchers. One-sided radiators bolted on the bus are capped by the bus walls (~4 × V^(2/3)), so at station scale it picks the ISS deployable panels (14 kg/m², flown); the lighter honeycomb panels (TRL 5) are left out.
- Cost per MW barely moves across the front (~$0.8 B per MW over 20 years, ~3× a ground datacenter; radiation adds ~6–15 %): **architecture decides feasibility and training time, not unit cost**.
- The result hinges on one assumption: that an uncorrectable HBM error crashes the job. If HBM errors could be absorbed in place, stations go back to ~500 km with thin shields and single stations grow much larger beyond heritage (not re-run since the December 2026 calibration).

</details>

<details>
<summary>Radiation vs. altitude</summary>

![Dose and restarts vs. altitude](docs/img/radiation.png)

| Orbit (dawn-dusk SSO, 10 mm Al) | 400 km | 500 km | 650 km | 800 km | 1,000 km | 1,400 km |
| --- | --- | --- | --- | --- | --- | --- |
| Dose, rad(Si)/year | 26 | 64 | 180 | 410 | 940 | 3,800 |
| Largest useful synchronous station (2.5 kg/GPU) | ~100 MW | ~47 MW | ~22 MW (600 km) | ~12 MW (700 km) | — | — |

More than 90 % of the dose below 1,000 km comes from the South Atlantic Anomaly; above, the orbit enters the inner Van Allen belt. Dose limits a commercial GPU's life (HBM misbehaves from ~2 krad), and single-event effects (one silent corruption per ~17 rad, one uncorrectable HBM error per ~44 rad, measured on a TPU) set how often training restarts. Details in [docs/MODEL.md](docs/MODEL.md#11-radiation).

</details>

## Limits of the model

A first-order engineering model, not a mission design tool: circular orbits, single-law wing stiffness, order-of-magnitude costs, a coarse debris table, static AP8/AE8 belts without cosmic rays or solar flares, and radiation error rates measured on a Google TPU applied to NVIDIA GPUs. Every estimate is flagged in the catalogue and in the UI. See [known simplifications](docs/MODEL.md#known-simplifications).

**Next:** SGP4 propagation with J2 drift and ground-station visibility, CesiumJS view from the CZML export.

## Sources

Turyshev, *arXiv 2604.27197* · Google Project Suncatcher, *arXiv 2511.19468* · NVIDIA Vera Rubin NVL72 space platform · Supermicro GB200 NVL72 datasheet · NASA advanced solar array wing · Tesat SCOT80 · Busek BHT-6000 · EnerSys ABSL · BCG (Aug. 2026) and Bain (Jul. 2026) on orbital datacenter economics · ESA Space Environment Report 2026 · DiLoCo, *arXiv 2311.08105* · Scaling laws for DiLoCo, *arXiv 2503.09799* · NASA AP8/AE8 via IRBEM · NIST PSTAR/ESTAR · Meta, *The Llama 3 herd of models*, arXiv 2407.21783 · Young (1974) on optimal checkpointing. Full list with links in [`data/catalog.json`](data/catalog.json).

Earth textures: NASA Blue Marble Next Generation (day), Black Marble 2016 (city lights) and GEBCO relief, at 2048 px (landing), 4096 px (High) and 8192 px (Ultra), built by [`web/scripts/make_earth_textures.py`](web/scripts/make_earth_textures.py); the Low and Mid levels use the three.js example textures (MIT), from NASA Visible Earth (public domain).

## Licence

MIT.

---

## En français

**Jusqu'où peut grandir un data center d'IA en orbite avant qu'une limite physique ne l'arrête ?** [Démo en ligne](https://orbital-ai-datacenter.vercel.app).

Ce simulateur open source tient en quatre onglets. **Composants** : chaque pièce d'un satellite d'IA, avec ses chiffres et ses sources, et les derniers modèles d'IA ; on peut ajouter une pièce sur mesure dans chaque groupe (un nom et toutes ses caractéristiques, préremplies avec la technologie la plus avancée du groupe). **Station** : les projets annoncés (SpaceX AI1, Starcloud, Google Suncatcher…) reconstruits pièce par pièce, et vos propres satellites ou stations, en choisissant chaque équipement et sa quantité. **Orbite** : une seule page 3D ; on y envoie un satellite ou une constellation depuis le constructeur (nommé d'après ses chiffres clés : puissance, GPU, masse, taille, nœuds, plans), on ajoute ou retire un groupe en un clic, on choisit séparément le nombre de plans orbitaux et de satellites par plan (ou un raccourci, ou une formation serrée) avec une ligne qui dit si les voisins sont à portée des lasers, puis on fait tourner le temps sur le globe (×60 jusqu'à 1 an par seconde) avec les limites et les événements de chaque groupe ; on zoome jusqu'aux satellites, ou on suit l'un d'eux de près (bouton loupe), à taille réelle ; l'onglet Entraînement garde la portée des lasers et la vitesse d'entraînement. Dans les vues satellite et station, souris et clavier marchent comme un éditeur 3D : clic gauche glissé pour tourner, clic molette pour déplacer, molette pour zoomer vers le curseur, double-clic pour centrer sur une pièce, et clic droit maintenu pour voler (la souris oriente, ZQSD / WASD avancent, A / E descendent et montent, Maj accélère). Chaque vue 3D affiche ses images par seconde et propose quatre niveaux graphiques (Bas, Moyen, Élevé, Ultra : ombres du soleil, Terre 4K avec relief, anti-crénelage). **Optimiseur** : toutes les combinaisons des technologies actuelles, le meilleur choix par cas (constellation, formation, station, stations + DiLoCo) selon la durée, le coût par entraînement, les kW par dollar ou les kg par kW. Entraînement uniquement. Chaque pièce affiche sa maturité (a volé ou non, niveau TRL, sources datées), et la page **Validation** confronte le moteur à des engins réels (ISS, iROSA, Starcloud-1, Suncatcher M1) en montrant les écarts tels quels.

**Résultats.** Environ <!--f:kg_per_kw-->41<!--/f--> kg par kW de calcul. Un satellite seul bute vers <!--f:sat_wall_kw-->140<!--/f--> kW sur la rigidité de ses ailes solaires (calées sur les iROSA de l'ISS), pas sur le lanceur. Un satellite assemblé sort de l'expérience ISS vers <!--f:iss_mw-->9<!--/f--> MW et devient trop souple vers <!--f:ceiling_mw-->72<!--/f--> MW. Les radiations (ceintures de Van Allen, anomalie de l'Atlantique Sud) font planter les GPU : au-dessus de ~500 km, une grande station perd trop de temps en redémarrages. Une constellation de petits satellites ne peut pas entraîner un modèle classe GPT-6 (8T paramètres, MoE) : une copie demande ~334 GPU Rubin, et les liens laser sont environ <!--f:laser_gap-->70<!--/f--> fois trop lents pour la répartir. Avec seulement des pièces qui ont volé (TRL 7+), seuls passent quelques satellites assemblés de 5 à 6 MW synchronisés par DiLoCo, avec des radiateurs déployables de type ISS : environ <!--f:d60_days-->60<!--/f--> jours pour ~<!--f:d60_cost_b-->26<!--/f--> milliards de dollars (<!--f:d60_nodes-->25<!--/f--> × <!--f:d60_node_mw-->4.7<!--/f--> MW, les lasers commencent à limiter), ou <!--f:d180_days-->180<!--/f--> jours pour ~<!--f:d180_cost_b-->8<!--/f--> milliards (<!--f:d180_nodes-->6<!--/f--> × <!--f:d180_node_mw-->5.9<!--/f--> MW). La page Validation compare le moteur à de vrais engins (ISS, iROSA, Starcloud-1, Suncatcher), dans l'onglet Satellites, tout est un satellite : un design trop gros pour un seul Starship V3 (masse, volume, ou ailes trop souples même à 8) devient automatiquement un satellite assemblé en orbite en plusieurs lancements, sur une ou plusieurs poutres parallèles, avec les mêmes réglages ; il est monté à partir de modules différents (calcul, énergie, radiateurs, cœur) reliés par de vrais câbles et tuyaux, avec centre de masse, rigidité et efforts d'amarrage, le tout en 3D à taille réelle (baies NVL72, panneaux, réservoirs, propulseurs, terminaux laser, poutre en treillis) qui suit chaque modification sans bouger la caméra, et la page Orbite fait voler un design minute par minute (éclipse, batterie, température) puis sur toute sa vie (usure, dose, ergol, débris, rentrée).

**Méthode.** Toutes les valeurs viennent de `data/catalog.json`, avec leurs sources et un drapeau « approx. » pour les estimations. Les équations sont dans `docs/MODEL.md`. Le moteur existe en Python (études, optimiseur) et en TypeScript (navigateur), et un test vérifie qu'ils donnent les mêmes résultats à 6 décimales.

**Construit avec l'IA.** La question, le périmètre et les décisions sont les miens ; Claude (Anthropic) a servi d'assistant de recherche et de binôme de programmation, de la revue de littérature au déploiement, en passant par les tests et la vidéo de démo générée par script.
