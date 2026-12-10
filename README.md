<div align="center">

# Orbital AI Datacenter

**How big can an AI datacenter in orbit get before physics says no?**

An open-source simulator that designs satellites, in-orbit-assembled stations and constellations for AI training and inference with today's hardware, and finds the physical wall that stops each one.

[**Live demo →**](https://orbital-ai-datacenter.vercel.app) &nbsp;·&nbsp; [Simulator](https://orbital-ai-datacenter.vercel.app/lab) &nbsp;·&nbsp; [Model and equations](docs/MODEL.md) &nbsp;·&nbsp; [Français](#en-français)

[![CI](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml/badge.svg)](https://github.com/10FX/orbital-ai-datacenter/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-React%20%C2%B7%20three.js-3178c6)
![Python](https://img.shields.io/badge/Python-pymoo%20NSGA--II-3776ab)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

[![Demo: landing page, 3D satellite, 100 MW station, constellation on the globe, optimiser](docs/img/demo.gif)](docs/media/demo.mp4)

<sub>30-second tour. Click for the full-resolution video (MP4).</sub>

</div>

## In 30 seconds

- **The question.** Frontier AI needs gigawatts. In a dawn-dusk orbit the sun almost never sets and space takes the heat away. So how far can you push an AI datacenter in orbit, and what breaks first?
- **The answer.** A single satellite tops out near **~220 kW** (its solar wings get too floppy, not the rocket). A station assembled in orbit leaves ISS experience at **~9 MW**, loses too much time to radiation crashes above ~12 MW at 700 km, and becomes too flexible near **~110 MW**. Small-satellite swarms **cannot** train a frontier model: the lasers between them are ~100× too slow. The best architecture, found by a genetic optimiser from scratch, is **a handful of 5–8 MW stations at 400–450 km, trained with DiLoCo**: a 10T-parameter MoE in two months for ~$7.4 B.
- **The work.** A physics engine (power, heat, mass, structure, orbits, radiation, networking, cost) written twice (TypeScript for the browser, Python for studies) that agree to 6 decimals, a sourced catalogue of real components, a multi-objective optimiser over 19 design variables, an interactive 3D app at real scale, CI on every push, and a live site.

## What the model finds

| Question | Answer | Try it |
| --- | --- | --- |
| Mass per kW of compute | ~42 kg/kW launched, ~160 L/kW stowed, ~6 m²/kW deployed | [Reference satellite](https://orbital-ai-datacenter.vercel.app/lab?preset=ref_100kw) |
| What stops one satellite? | Not the launcher: the **stiffness of the solar wings**, ~220 kW with two wings | Growth tab |
| Biggest satellite on one Starship | ~2.3 MW fits in 100 t, but needs ~14,000 m² of wings (4–5× the ISS) | [Biggest single satellite](https://orbital-ai-datacenter.vercel.app/lab?preset=biggest_starship) |
| Biggest assembled station | ~9 MW (ISS-class mass), ~12 MW (radiation restarts at 700 km), ~25 MW (debris), **~110 MW** (rigidity, ~800 m span) | [100 MW station](https://orbital-ai-datacenter.vercel.app/lab?preset=station_100mw) |
| Train a 10T MoE across 200 small satellites | Impossible: ~44 Tbit/s needed per satellite, lasers give ~0.4 | [Constellation](https://orbital-ai-datacenter.vercel.app/lab?preset=constellation_sync&view=globe) |
| Where to fly? | **400–450 km.** Trapped protons crash GPUs every few days; at 800 km a 6 MW station loses half its time to restarts, at 420 km under 10 % | Radiation, below |
| Best architecture (NSGA-II, 19 variables) | **2–15 stations of 5–8 MW + DiLoCo.** 10T MoE in 60 days for ~$7.4 B (6 × 7.4 MW), in 30 days for ~$16 B (15 × 6.4 MW) | [Optimiser](https://orbital-ai-datacenter.vercel.app/lab?view=pareto) |

| A 150 kW satellite at real scale | A 100 MW station of 1,000 docked cells |
| --- | --- |
| ![Satellite](docs/img/satellite.png) | ![Station](docs/img/station.png) |
| **200 satellites on the globe: laser links in red are the bottleneck** | **Pareto front of cost vs. training time** |
| ![Constellation](docs/img/globe.png) | ![Optimiser](docs/img/optimiser.png) |

## Architecture

```mermaid
flowchart LR
  subgraph data["data/ · single source of truth"]
    C["catalog.json<br/>components, physics, costs<br/>+ sources + approx flags"]
    P["presets.json<br/>7 scenarios"]
  end
  subgraph py["engine/ · Python"]
    E1["orbitalsim<br/>orbit · satellite · scenario"]
    O["NSGA-II optimiser<br/>pymoo, 19 variables"]
    CLI["CLI: evaluate · walls ·<br/>explore · optimise · czml"]
  end
  subgraph web["web/ · React + TypeScript"]
    E2["TS engine<br/>same equations"]
    UI["Landing page + 3D lab<br/>three.js / R3F"]
  end
  C --> E1 & E2
  P --> E1 & E2
  E1 --> O --> F["pareto_frontier.json"] --> UI
  E1 --> R["reference_results.json"] -. "vitest: TS == Python to 1e-6" .-> E2
  E2 --> UI
```

- **One source of truth.** Every figure lives in [`data/catalog.json`](data/catalog.json) with its source (NVIDIA, Supermicro, NASA, Tesat, Busek, EnerSys, Google Suncatcher, BCG, ESA…) and an `approx` flag when it is an estimate. The UI shows those flags next to each limit.
- **Two engines, one model.** The browser needs instant feedback, studies need Python. Both implement [the same equations](docs/MODEL.md); a test fails if they drift apart on any preset.
- **Tested against the research.** Python tests assert the published orders of magnitude (~40 kg/kW, ~1 m² of radiator per kW at 350 K, the ~200 kW / ~10 MW / ~100 MW walls, ~556 GPUs per 10T replica).
- **Growth walls by bisection.** The engine grows a design (GPUs per satellite, or cells per station) and finds where each of ~15 physical limits binds: launcher mass and fairing, wing and radiator stiffness, GPU junction temperature, radiation dose and restarts, debris, laser bandwidth and range, propellant, launch cadence, assembly heritage.
- **Radiation.** Trapped protons and electrons (NASA AP8/AE8 via IRBEM) averaged over the orbit, dose behind aluminium, single-event error rates measured by Google on TPUs, and the time lost to restarts with optimal checkpointing (Young), calibrated on Meta's Llama 3 failure log. Checked against Suncatcher: 180 vs. 150 rad/year at 650 km.
- **Optimiser.** NSGA-II searches whole architectures (satellite or station, GPU, cell size, wings, radiators, shielding, lasers, launcher, altitude, orbit, number of nodes, layout, DiLoCo or synchronous) for the Pareto front of cost, training time and margin to the walls, then each deadline is polished by a single-objective GA.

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
npm run dev          # http://localhost:5173 (landing) and /lab (simulator)
npm test             # engine tests, including TS == Python

# Python engine
cd engine
uv sync --extra dev --extra optim
uv run orbitalsim presets
uv run orbitalsim evaluate ref_100kw
uv run orbitalsim walls ref_100kw          # where each limit binds as you grow it
uv run orbitalsim optimise                 # NSGA-II, ~2 min, writes data/pareto_frontier_10t_moe.json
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
      121 GPUs     0.22 MW  Solar wing stiffness
      237 GPUs     0.43 MW  Launcher mass (Falcon 9 (reusable))
      284 GPUs     0.51 MW  Deployed area vs. heritage
      474 GPUs     0.85 MW  Debris impacts (1–10 cm) over lifetime
      520 GPUs     0.94 MW  Fairing volume (Falcon 9 (reusable))
      799 GPUs     1.44 MW  Radiator wing stiffness
```

```
$ uv run orbitalsim optimise
[heritage] 360,000 evaluations, 228 designs kept
  Train in ≤ 30 days        Assembled stations + DiLoCo   15 × 6.4 MW    30.0 days    16.1 B USD  margin 0.76 (station_mass)
  Train in ≤ 60 days        Assembled stations + DiLoCo    6 × 7.4 MW    60.0 days     7.4 B USD  margin 0.88 (isl_bandwidth)
  Train in ≤ 100 days       Assembled stations + DiLoCo    5 × 5.3 MW   100.0 days     4.3 B USD  margin 0.65 (isl_bandwidth)
[beyond_heritage] 360,000 evaluations, 283 designs kept
  Train in ≤ 60 days        Single assembled station       1 × 40.7 MW    60.0 days     7.5 B USD  margin 5.45 (station_mass)
```

</details>

<details>
<summary>What the optimiser says, in detail</summary>

- **Small-satellite constellations never make the front** for training: the 10T model does not fit in one satellite, and synchronous training across satellites needs ~100× the laser bandwidth available.
- **Within heritage** (no station heavier than the ISS, no array bigger than the ISS's), the winners are always a few assembled stations close to the ISS-mass limit (5–8 MW each), as many as the deadline needs.
- **Beyond heritage**, one single station wins up to ~40 MW: one replica means no DiLoCo loss. Above that, radiation restarts make several stations cheaper (5 × 18 MW for a one-month run).
- **Radiation pulls everything down to 400–450 km.** Each crash rolls the whole synchronous group back to its last checkpoint. The optimiser also adds 1.5–10 kg of aluminium per GPU (13–70 mm) and runs the radiators at 363 K, the hottest the GPU junction allows.
- Cost per MW barely moves across the front (~$0.7 B per MW over 20 years, ~2.5× a ground datacenter; radiation adds ~6–15 %): **architecture decides feasibility and training time, not unit cost**.
- The result hinges on one assumption: that an uncorrectable HBM error crashes the job. If HBM errors could be absorbed in place, stations go back to 500 km with thin shields, and one station wins up to ~80 MW beyond heritage.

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

Earth textures: three.js examples (MIT), from NASA Visible Earth (public domain).

## Licence

MIT.

---

## En français

**Jusqu'où peut grandir un data center d'IA en orbite avant qu'une limite physique ne l'arrête ?** [Démo en ligne](https://orbital-ai-datacenter.vercel.app).

Ce simulateur open source compose un satellite bloc par bloc (GPU, ailes solaires, radiateurs, batterie, liens laser, propulsion, structure), en fait une station assemblée en orbite ou une constellation, et affiche aussitôt les budgets (puissance, chaleur, masse, volume, surface, FLOPS, débit, coût) et les limites physiques, de la plus proche à la plus lointaine, en 3D et à l'échelle réelle.

**Résultats.** Environ 42 kg par kW de calcul. Un satellite seul bute vers 220 kW sur la rigidité de ses ailes solaires, pas sur le lanceur. Une station assemblée sort de l'expérience ISS vers 9 MW et devient trop souple vers 110 MW. Les radiations (ceintures de Van Allen, anomalie de l'Atlantique Sud) font planter les GPU : au-dessus de 450 km, une grande station perd trop de temps en redémarrages. Une constellation de petits satellites ne peut pas entraîner un modèle de 10 000 milliards de paramètres : les liens laser sont 100 fois trop lents. Un algorithme génétique multi-objectif (NSGA-II, 19 variables) retrouve seul la meilleure architecture : quelques stations de 5 à 8 MW vers 400-450 km, synchronisées par DiLoCo, par exemple 6 × 7,4 MW pour entraîner le modèle en 60 jours pour environ 7,4 milliards de dollars.

**Méthode.** Toutes les valeurs viennent de `data/catalog.json`, avec leurs sources et un drapeau « approx. » pour les estimations. Les équations sont dans `docs/MODEL.md`. Le moteur existe en Python (études, optimiseur) et en TypeScript (navigateur), et un test vérifie qu'ils donnent les mêmes résultats à 6 décimales.

**Construit avec l'IA.** La question, le périmètre et les décisions sont les miens ; Claude (Anthropic) a servi d'assistant de recherche et de binôme de programmation, de la revue de littérature au déploiement, en passant par les tests et la vidéo de démo générée par script.
