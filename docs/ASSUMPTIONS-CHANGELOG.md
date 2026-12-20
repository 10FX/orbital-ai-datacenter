# Assumptions changelog

Changes to the catalogue (`data/catalog.json`) or to the engines that moved published results, newest first. Every result the site or the Python engine writes says which catalogue it was computed with: its `version` string and a fingerprint of its whole content (12 hex digits, `orbitalsim version`, MODEL.md §23). A file or link stamped with another fingerprint was computed with different assumptions.

Rules for this file:

- Add an entry for every change that moves a published figure (README, landing page, optimiser front, MODEL.md). Give the old and new values with their units, and the figures that moved.
- When the catalogue's `version` string changes, this file must name it ("catalogue X.Y"): a test fails otherwise (`engine/tests/test_version.py`).
- Figures come from the pull request descriptions and the regenerated files of the time. "Not recorded" means nobody wrote the before and after down.

Current: **catalogue 2.3** (since PR 58). The fingerprint changes with any edit of the file, comments and sources included.

## 20 Dec 2026, PR 58: catalogue 2.3, SparseLoCo and the model split in compressed pipeline stages

- **Two training strategies** (MODEL.md §31), in both engines, the NSGA-II search space and the Rankings tab. `sparseloco`: top 3 % of the outer gradients in 2 bits, 0.27 bit per parameter gathered from each other replica (measured, arXiv 2508.15706; Covenant-72B). `pipeline`: a model too big for one node is split by layers over k nodes, each sending 2 × batch × d × 16 bits of activations per step, projected to 1/8 if the lasers fall short (efficiency ×0.83, extrapolated from 178M-1B tests, arXiv 2601.02360); pipelines sync with SparseLoCo. New catalogue values: `networking.sparseloco_bits_per_param` and `networking.pipeline` (hidden-width coefficient 0.094, 16-bit activations, 50 % overlap window, ≥ 32 microbatches, keep 1/8, efficiency 0.83). The existing strategies and presets give the same figures as before.
- **Example**: `constellation_sync` (200 × 150 kW, GPT-6 class) with `pipeline`: ~334 days (7 satellites per pipeline, 28 pipelines, 0.15 Tbit/s needed per satellite) instead of ~100,000 days with the scale-out split.
- **Rankings tab**: new fleets "constellation, model split" (long-range lasers) and "tight formation (< 1 km), model split" (two short-range terminals, prospective readiness only). Announced parts, 30 B USD, GPT-6 class: 168 × 0.36 MW in 154 days, run ~1.06 B USD, behind the assembled fleets (24 × 4.7 MW, 70 days). Prospective parts: a formation of 656 × 0.36 MW in 41 days, run ~0.68 B USD, level with the best assembled fleet (44 days, 0.71 B USD), far beyond the 81 satellites Suncatcher studied.
- **Published front** (beyond heritage, announced parts): SparseLoCo replaces DiLoCo in most picks at the same cost, and no constellation joins the front. 60 d 24 × 4.7 MW $26.0 B → 24 × 4.7 MW $25.9 B; 100 d 11 × 5.8 MW $14.7 B → 15 × 4.3 MW $14.8 B; 180 d 5 × 6.6 MW $7.8 B → 6 × 5.6 MW $7.7 B; 365 d 11 × 1.4 MW $3.6 B → 3 × 5.3 MW $3.6 B. Within heritage: 100 d 19 × 3.4 MW → 12 × 5.3 MW ($14.7 B), 180 d 9 × 3.7 MW → 8 × 4.2 MW ($7.7 B). Flown parts, one year: 24 × 3.6 MW $41.8 B → 15 × 5.8 MW $41.1 B. Robust 180 d: 8 × 6.7 MW $14.0 B (86 %) → 9 × 5.5 MW $12.9 B (82 %). The front is flat, so the picks move more than the costs.

## 19 Dec 2026, PR 54: catalogue 2.2, station modes, radiator environment, radiation spread per chip, MFU at scale

- **Station span from its truss mode** (point 13, MODEL.md §26): the fixed 800 m cap (`limits.station.max_rigid_span_m`, estimate) is replaced by the span where the first bending mode of the station's CFRP trusses meets the 10 mHz floor, with a joint factor of 0.8 (estimate): ~750 m (792 m with rigid joints). `station_span` becomes a physical limit. Span wall of `station_100mw`: 72 → 63 MW.
- **Radiator absorbed flux computed** (point 11, MODEL.md §27): 250 W/m² per face (150 single-sided), fixed, → Earth infrared (CERES, 239 W/m²), albedo (0.29) and Sun on a panel flown edge-on, plus 30 W/m² from the satellite's own structure (60 single-sided): ~100-120 W/m² per face new, ~110-170 at end of life. New panel efficiency 0.76 (fins, fluid-to-surface drop), fitted on the ISS radiators, which become a calibrated case. Reference satellite: radiators 105 → 116 m², 42 kg/kW unchanged. AI1 radiator bench +33 % → +48 % (still pessimistic). Knob `absorbed_flux` range 0.4-1.1 → 0.7-1.6 of the new value.
- **Radiation errors per accelerator** (point 25, MODEL.md §28): central values unchanged; the Monte-Carlo knob is weighted per chip (`see.spread`: 0.35 for the tested TPU v6e, 0.8 for TPU v7, 1 for the chips extrapolated from it).
- **MFU at scale** (point 33, MODEL.md §29): MFU × (1 − 0.03 log₂(synchronous GPUs / 6,144)), within 0.6-1.1 (Llama 3, MegaScale).
- **Published front** (announced parts, beyond heritage): the front is flat, so the cheapest picks changed although the old ones moved little. 60 d 5 × 21.2 MW $25.5 B → 24 × 4.7 MW $26.0 B (the old pick now costs $26.1 B and takes 60.5 days); 100 d 1 × 59.1 MW $14.7 B → 11 × 5.8 MW $14.7 B (old: 106 days); 180 d 1 × 32.5 MW $7.8 B → 5 × 6.6 MW $7.8 B (old: 185 days); 365 d 1 × 15.6 MW $3.7 B → 11 × 1.4 MW $3.6 B. Within heritage: 60 d 25 × 4.7 MW $27.0 B → 24 × 4.7 MW $26.1 B; 180 d 9 × 3.9 MW $8.1 B → 9 × 3.7 MW $7.7 B. Flown parts, one year: 12 × 7.2 MW $41.0 B → 24 × 3.6 MW $41.8 B.
- **Robust picks**: central picks succeed in 3-5 % of draws (was 6-9 %). 180 d robust 1 × 59.1 MW $16.8 B (84 %) → 8 × 6.7 MW $14.0 B (86 %); one year 2 × 15.7 MW $8.1 B (88 %) → 16 × 1.5 MW $6.2 B (82 %). Still none at 80 % for 60 or 100 days (best 18 % and 68 %).

## 19 Dec 2026, PR 53: catalogue 2.1, provenance of each value, versions, uncertainty ranges, robust picks, assembled builder

- **catalogue 2.1**: the `rules` block of PR 52 (readiness, constraint kinds, limits) plus `rules.provenance` and per-part `provenance` maps (status measured, announced, extrapolated, estimated or speculative for each value, with source and date). No numeric value changed: the engines' reference results are identical, only the version stamps are new.
- **Assembled builder** (Satellites tab, TS only): at most 8 solar wings per power segment (more segments instead of more wings), compute modules shrink until one truss passes its 10 mHz floor, as many parallel trusses as needed (was at most 12), radiators capped so the fluid line keeps the GPU junction in range. Every published pick now opens in the builder with no blocking check (before: every beyond-heritage pick failed its truss mode, 1.2× to 8.8×). New marker `cross_truss_mode` (not blocking). Assembly presets (MODEL.md §14 figures): pipes of the grouped layout 11× → 9× heavier than the distributed one, grouped layout first mode 7 → 6 mHz, distributed 13.7 → 12.9 mHz, truss length 450–460 → 450–470 m.
- **Uncertain assumptions as data**: the 13 knobs of the Assumptions sheet (ranges, slider bounds, targets) move from `assumptions.ts` into `catalog.uncertainty`, with a Monte-Carlo distribution (log-triangular, mode at 1) and two correlation groups (MODEL.md §24). Ranges and sliders unchanged; 30 new values, all `estimated`. New `orbitalsim montecarlo`.
- **Uncertainty ranges and robust picks**: the README, landing page and results panel quote P5–P95 under the documented ranges; the optimiser front gains a `robust` block per study (200 shared draws, seed 1, MODEL.md §25). The central picks finish in time in 6–9 % of draws; no design reaches 80 % in 60 or 100 days; robust picks: 180 days 1 × 59.1 MW ~$17 B (central 1 × 32.5 MW ~$8 B), one year 2 × 15.7 MW ~$8 B (central 1 × 15.6 MW ~$4 B).
- Published front designs and engine figures: unchanged (the front was recomputed with catalogue 2.1, designs identical).

## 18 Dec 2026, PR 52: lot 1 of the 100-point review

- **Readiness of every part**: three modes (flown, announced = flown + qualified + announced, prospective = all) filter every part list in the grid and both NSGA-II searches. Before: a TRL ≥ 7 filter on radiators, lasers and launchers only; GPUs and solar fixed. New flown parts: Airbus PSR 100V power bus (`pmad_100v`, 2.35 kg/kW, 98.8 %) and L3Harris XR-5 Hall thruster (`xr5_xenon`, 290 mN, Isp 1,800 s modelled).
- **Training window** (new limit `training_window`): the run must end within the fleet's life, 365.25 × (life × (1 + renewals) − launch years) days. Published designs past the window: 64 → 0; grid winners past it: 4 of 263 → 0 of 259.
- **Wing count** (new limit `solar_wing_count`): at most 8 solar wings per satellite or per module of an assembled satellite. NSGA-II wing range 2–12 → 2–8; preset `biggest_starship` 12 → 8 wings (its wings 2.1× → 2.5× too soft).
- **Constraint kinds and one verdict**: each limit has a kind (physics, design threshold, flight-experience marker, programme) and the verdict modes where it blocks; the grid and both NSGA-II share one verdict. Obsolescence no longer blocks (it did in the heritage mode).
- **Published front** (announced parts, beyond heritage): 60 d 5 × 21.05 MW $24.6 B → 5 × 21.18 MW $25.5 B; 100 d 1 × 59.7 MW $14.1 B → 1 × 59.1 MW $14.7 B; 180 d $7.5 B → $7.8 B; new 365-day target 1 × 15.6 MW $3.7 B. Within heritage: 60 d $26.6 B → $27.0 B (25 × 4.75 MW); 180 d 5 × 6.88 MW $7.7 B → 9 × 3.95 MW $8.1 B. New flown-parts study (H100): fastest run ~277 days; one year 12 × 7.2 MW, ~$41 B. Biggest single assembled satellite ~65 MW → ~76.5 MW.
- Unchanged: scaling walls of `ref_100kw` and `station_100mw`.

## 16 Dec 2026, PR 51: wing stiffness floor 0.06 Hz, up to 8 wings

- Floor of the wings' first mode 0.01 Hz (estimate) → 0.06 Hz (ISS wings measured in flight). Scaling walls add wings up to 8. Station truss keeps its own 0.01 Hz floor (`limits.station.min_truss_mode_hz`).
- Flight-experience limits (deployed area, ISS mass) became markers that do not block in the beyond-heritage mode.
- One satellite: first physical wall ~364 kW (8 wings), then Falcon 9 mass (~450 kW). Assembly presets 4.5 → 3.4 MW.
- Front, beyond heritage: 60 d 5 × 21 MW $24.6 B, 100 d 1 × 60 MW $14.1 B, 180 d 1 × 32 MW $7.5 B. Heritage: 25 × 4.7 / 10 × 6.7 / 5 × 6.9 MW.

## 16 Dec 2026, PR 50: engine accuracy review

- Wing stiffness law fitted on flown wings: f = 0.40 Hz × (4.83 m / L)^1 (was ∝ 1/L², 0.1 Hz at 12.5 m), about 5× stiffer for big wings. Wing stiffness wall of one satellite ~140 kW → ~3.3 MW; first wall of one satellite became flight heritage (~340 kW), then Falcon 9 mass (~440 kW).
- Atmosphere: NRLMSIS 2.1 table (F10.7 = 200) instead of one exponential, which was 2× too thin at 700 km and 9× at 1,000 km.
- Falcon 9 price 3,000 → 4,200 USD/kg (74 M USD / 17.5 t).
- Front, heritage: 60 d 24 × 5.0 MW $26.6 B; 100 d 10 × 6.7 MW $15.0 B; 180 d 6 × 5.8 MW $7.8 B.

## 16 Dec 2026, PR 49: equipment wear

- New reliability model in both engines: GPU failures with an Arrhenius temperature factor and HBM dose degradation, cold spares, robotic servicing, latch-up, laser terminal failures, solder thermal cycling, atomic oxygen, radiator coating ageing.
- Limits checked at end of life (minimum 75 % of GPUs working); 5-year economic life.
- Reference satellite: 78.6 % of GPUs working at end of life (89 % on average), cost per useful MW +12 %.
- Front, heritage: 60 d 25 × 4.8 MW $26.9 B; 100 d 10 × 6.5 MW $14.8 B; 180 d 8 × 4.4 MW $7.9 B; picks moved to ~356 K radiators with 1–3 % spare GPUs.

## 14 Dec 2026, PR 44: assumption sliders

- No catalogue change. The visitor's sliders (launch price, solar W/kg, wing stiffness, radiator mass, GPU price, radiation upsets, laser rate, MFU, debris flux) scale the live catalogue in the browser; the landing page and the validation page keep the published figures. Design files and CSV exports record the sliders that were moved.

## 13 Dec 2026, PR 42: debris flux

- The 1 cm debris flux table was ~5× too high; it now follows ESA MASTER / NASA ORDEM orders of magnitude. The assembled-satellite debris limit counts modules destroyed per year (more than 40 J per gram, flux ∝ d^-1.5) against about one replacement flight a year. Debris wall ~16 MW → ~530 MW.

## 11 Dec 2026, PR 33: training validation cases

- Validation bench: Llama 3 and DeepSeek-V3 replaced by Solar Open (Jan. 2026, 480 B200, measured tokens/s per GPU) and NVIDIA's 2026 fleet MFU. Training-time range widened to ×0.75–×1.75. Engine figures: not recorded as changed.

## 11 Dec 2026, PR 31: gradient exchange model and target models

- Required laser bandwidth derived from model size, step time and method (data-parallel ring all-reduce, DiLoCo with 4-bit outer gradients every 10 steps), in both engines (catalogue `networking`: batch 16 M tokens, 10 DiLoCo steps, 4 bits, 16-bit gradients, 0.14 communication window).
- Target models: the 11 open-weights models of the Artificial Analysis index plus speculative GPT-6 and Fable 5 classes.
- Front: 60 d 25 × 4.7 MW $25.7 B (lasers limiting); 100 d 11 × 6.2 MW; 180 d 6 × 5.9 MW $7.6 B.

## 10 Dec 2026, PR 20: body-mounted radiator area

- New limit `body_radiator_area` = 4 × V^(2/3) of the packed bus. The optimiser picks ISS-style deployable radiators at station scale. Front figures: not recorded.

## 10 Dec 2026, PR 19: solar wings calibrated on iROSA, ISS radiator

- Solar packing covers booms, gaps and hot cells (III-V 0.60, Si 0.56), calibrated on iROSA (~246 W/m²): wings ~1.5× larger. Wing stiffness wall of one satellite ~210 → ~140 kW.
- New flown radiator: ISS deployable ammonia panels, 14.2 kg/m²; the 5 kg/m² honeycomb panel became a TRL 5 target.
- Front, heritage: 60 d 22 × 5.5 MW; 180 d 5 × 6.9 MW.

## 10 Dec 2026, PR 18: readiness and validation bench

- Every part carries a status (flown, qualified, announced, ground only, concept), a TRL and dated sources. New validation page against the ISS, iROSA, Starcloud-1 and Suncatcher M1. Engine figures: not recorded as changed.

## 10 Dec 2026, PR 10: catalogue 2.0 (bill of materials v2)

- **catalogue 2.0**: 7 accelerators, host parts, PMAD, attitude control, avionics, ground links, thermal-loop pumps. Rubin ~2.8 kW per GPU with its host (~200 kW per NVL72). Hand-set parts checked (power supply, battery energy, momentum, junction temperature). December 2026 target models and an 11-project file (`data/projects.json`). Before/after figures: not recorded.

## 10 Dec 2026, PR 6: radiation model

- AP8/AE8 dose tables (400–2,000 km, 4 inclinations, 0.2–50 mm Al), shielding from kg per GPU, lifetime dose limit (×2 margin on 2 krad HBM), error and crash rates from Suncatcher proton tests, restarts with optimal checkpointing (new limit `radiation_restarts`). Optimiser altitude range 400–1,500 km; front regenerated. Before/after figures: not recorded.

## 10 Dec 2026, PR 3: constellation optimiser

- First NSGA-II front (18 variables). DiLoCo efficiency falls with the number of replicas, 1/(1 + 0.011 · log2(M)²); formation clusters need 3 spans of spacing (both engines). Within heritage: 2–10 assembled stations of 6–9 MW with DiLoCo (60 d: 5 × 8 MW, $6.3 B).
