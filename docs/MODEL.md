# Physical model

First-order model, built to answer one question: **when an AI datacenter in orbit grows, which physical limit binds first?** Every number comes from [`data/catalog.json`](../data/catalog.json), with its source and an `approx` flag when it is an estimate. The same model is implemented twice, in TypeScript ([`web/src/engine`](../web/src/engine)) for the interactive app and in Python ([`engine/src/orbitalsim`](../engine/src/orbitalsim)) for batch studies. A test compares both on every preset to 6 decimals.

## 1. Orbit

Circular orbit at altitude *h*, radius *r = R⊕ + h*.

- Period *T = 2π √(r³/μ)*, velocity *v = √(μ/r)*.
- Sun-synchronous inclination from the J2 nodal drift: *cos i = −Ω̇☉ / (1.5 n J2 (R_eq/a)²)*, with *Ω̇☉ = 360°/year*. Gives 97.8° at 600 km.
- Eclipse fraction for a beta angle β (cylindrical shadow): *f = acos(√(h² + 2R⊕h) / (r cos β)) / π* when *β < asin(R⊕/r)*, else 0. A dawn-dusk orbit keeps β around 60–90°, so eclipses are short and seasonal; any other orbit sees β = 0 at worst (~36 min per orbit at 550 km).

## 2. Power

- Compute *P_c = N_gpu × P_gpu* (rack-level, 1.8 kW per Rubin GPU).
- Load *P_load = P_c + P_isl + 3 % housekeeping*.
- Battery keeps a fraction of the load through the worst eclipse plus a 30 min safe-mode reserve, sized at 30 % depth of discharge (≈30,000 LEO cycles).
- Array, end of life: *P_EOL = (P_load + E_eclipse / (t_sun × η_batt)) / η_PMAD*.
- Array, start of life: *P_BOL = P_EOL / (1 − d)^years*. With silicon cells this gives ≈1.3 kW of array per kW of compute.
- Area *A = P_BOL / (1361 W/m² × η_cell × packing)*, mass from the wing-level W/kg, stowed volume from kW/m³.

## 3. Heat

All electrical power ends up as heat: *Q = P_load + PMAD losses*.

- Net flux per m² of panel: *q = faces × (ε σ T⁴ − q_abs)*, with *q_abs ≈ 250 W/m²* per face (Earth IR + albedo, approx.).
- At 350 K, two faces: ≈1,030 W/m², so ≈1 m² per kW (the SpaceX AI1 announcement quotes 110 m² for ~100 kW).
- GPU junction ≈ *T_radiator + 15 K* (loop + cold plate). This is why the radiator temperature cannot simply be raised: area falls as T⁴ but the chips cook above ~105 °C.

## 4. Structure and stiffness

Each wing is a rectangle of aspect ratio 3. Its first bending mode scales as *f = f_ref (L_ref / L)²* with *f_ref = 0.1 Hz* at *L_ref = 12.5 m* (ROSA-class wing). The attitude control needs *f ≥ 0.01 Hz* (approx.). This single law reproduces the research finding that nothing has been designed above ~150–200 kW per satellite: with two wings the wall sits at ~210 kW. More, shorter wings push it back (with *n* wings, *f ∝ n*).

ADCS, frame, harness, hinges = 25 % of the mass of everything else (Turyshev).

## 5. Drag and propellant

*F = ½ ρ(h) v² C_D A_front*, with an exponential atmosphere fitted to 1×10⁻¹² kg/m³ at 550 km near solar maximum, and *A_front = 15 %* of the deployed area (panels flown edge-on). Δv over life plus a fixed budget (deorbit, avoidance), propellant from the rocket equation with a Hall thruster at 2,000 s. Mass and drag are iterated to convergence.

## 6. Launch

Satellites per launch = *min(⌊payload / mass⌋, ⌊usable volume / packed volume⌋)*, packed volume = raw stowed volume / 0.5 fill factor. At ~40 kg/kW and ~165 L/kW the satellite density is ~240 kg/m³, above the ~120–230 kg/m³ "switch-over" density of Falcon 9 and Starship: launchers are **mass-limited**.

## 7. Stations (in-orbit assembly)

A station is *N* autonomous cells (each one the satellite above, with its own power and radiators: carrying MW over hundreds of metres of cable or fluid loop is too heavy) docked into a flat sheet, +12 % for ports, beams and fibre.

| Limit | Model | Where it binds (100 kW cells) |
| --- | --- | --- |
| Assembly experience | station mass vs. ISS (420 t) | ~9 MW |
| Untrackable debris | 1–10 cm flux × area, vs. 10 impacts/year | ~25 MW |
| Rigidity / attitude | span √(area) vs. ~800 m | ~110 MW |
| Cost and cadence | lifetime cost vs. budget, launches vs. cadence | ~1 GW (~700 B USD over 20 years) |

## 8. Fleet and workload

- Minimum GPUs to hold one replica: *params × bytes/param / HBM*. Training a 10T-parameter model with 16 bytes/param (weights, gradients, Adam) on 288 GB GPUs needs ~556 GPUs, far more than one satellite.
- Links needed per node: synchronous training across nodes ≈ 533 Gbit/s per GPU (~40 Tbit/s per 75-GPU satellite); DiLoCo with a full replica per node ≈ 0.3 Tbit/s per node; inference ≈ 0.5 Gbit/s per GPU.
- Effective MFU = *MFU × strategy factor × min(1, provided / needed)*. For DiLoCo the strategy factor is *0.95 / (1 + 0.011 × log2(M)²)* with *M* replicas (one per node): ~0.87 at 8 replicas, ~0.68 at 64. Calibrated on Charles et al. 2025 (*Scaling laws for DiLoCo*), where the loss gap to data-parallel grows with *M* (+0.3 % at *M* = 4 for 10B parameters, +1.1 % at *M* = 8 for 2.4B) and shrinks with model size.
- Nodes flying in a formation cluster must stay at least 3 spans apart (limit `cluster_spacing`).
- Training time = *6 × active params × tokens / (GPUs × FLOPS × MFU_eff × availability)*. Hybrid 6 × 6 MW + DiLoCo trains the 10T MoE in ~2 months, consistent with the research figure (~12,000 Rubin, ~100 days).

## 9. Growth walls

For a satellite the engine grows the GPU count; for a station, the number of cells. For each limit that tightens with size it finds by bisection the largest size that still respects it. The walls, sorted, are the core output: *what stops you first*.

## 10. Constellation optimiser

`orbitalsim optimise` (module `constellation.py`, needs the `optim` extra) searches whole architectures with pymoo's NSGA-II.

- **Variables (19)**: satellite or station, GPU model, GPUs per satellite/cell (8–2,000, log), cells per station (2–3,000, log), solar technology, number of wings (2–12), radiator type and temperature (300–365 K; the junction limit binds at 363 K), laser terminal and count, launcher, altitude (400–1,500 km), shielding (0–12 kg of aluminium per GPU, up to ~90 mm), dawn-dusk SSO or 53° inclined, number of nodes (1–1,000, log), Walker or formation cluster, planes, cluster spacing, DiLoCo or synchronous. Each lives in [0, 1] and is decoded to a full scenario; everything else comes from the base preset (workload, budget, deployment time, lifetime).
- **Objectives**: total cost (hardware + launch + 5 years of operations), training time, and margin = the worst ratio among the scaling walls. Compute is not a fourth objective: for a given architecture it is the inverse of the training time.
- **Constraints**: every hard limit ≤ 1, workload feasible. In *heritage* mode the soft limits (ISS mass, ISS array area, debris) are constraints too; in *beyond heritage* they only count in the margin.
- **Search**: population 200, 300 generations, 3 seeds, initial population seeded with one design per architecture family (small-satellite constellation, ~1 MW satellites, one huge satellite, hybrid stations, one huge station, synchronous stations) plus random designs. Then, for each target training time (30, 60, 100, 180 days), a single-objective GA minimises cost under *days ≤ target* (ε-constraint), started from the front. The best costs agree within ~5 % across seeds (most within 1 %).
- **Technology**: `--tech current` (default) excludes the catalogue's target items (lightweight radiators, short-range DWDM links, 150 t Starship); `--tech near_term` adds them.

## 11. Radiation

Module `radiation.py` / `radiation.ts`, tables in `catalog.json → radiation.environment`, generated once by [`engine/tools/radiation_tables.py`](../engine/tools/radiation_tables.py).

**Environment.** Trapped protons (AP8, solar minimum: the worst case for protons) and electrons (AE8, solar maximum) from NASA's models, through the IRBEM library, averaged over 2,592 points of a circular orbit (the Earth turns under the orbit, so every longitude is visited). Dose in silicon at the centre of an aluminium sphere: each particle loses energy across the shell (Bethe proton ranges, Katz-Penfold electron ranges), then deposits its stopping power. Grid: 400–2,000 km, inclinations 30/53/75/98°, 0.2–100 mm (thicker shields are clamped to 100 mm). Galactic cosmic rays and solar flares are not included.

| Dose behind 10 mm Al, 98° (rad(Si)/year) | 400 km | 500 km | 650 km | 800 km | 1,000 km | 1,400 km |
| --- | --- | --- | --- | --- | --- | --- |
| Protons + electrons | ~26 | ~64 | ~180 | ~410 | ~940 | ~3,800 |

Check: Google's Suncatcher paper quotes ~150 rad/year at 650 km dawn-dusk behind 10 mm; the tables give ~180. Below ~1,000 km, more than 90 % of the proton dose is received crossing the **South Atlantic Anomaly**, where the inner **Van Allen belt** dips to a few hundred kilometres; from ~1,000 km the orbit is inside the belt over a growing share of its path, and the dose keeps growing ~4× every 400 km.

**Shielding.** The shield mass per GPU wraps each rack, taken as a cube of the stowed compute volume: 1 kg per GPU is ~7 mm of aluminium on a 72-GPU Rubin rack, plus ~3 mm from the rack, cold plates and satellite skin. High-energy protons go through: from 10 to 30 mm the dose only falls ~40 %. A lower orbit helps far more.

**Total dose.** Lifetime dose × 2 (ECSS radiation design margin) must stay under 2 krad(Si), where the HBM of a commercial AI accelerator started to misbehave under Google's proton beam (no hard failure up to 15 krad). Limit `tid_lifetime`.

**Single-event effects.** In low orbit, upsets come from the same trapped protons, so rates follow the proton dose behind the shield. Per GPU, from Suncatcher's tests (TPU v6e, no public data for NVIDIA parts): one silent data corruption every ~17 rad, one uncorrectable HBM error every ~44 rad, one chip crash every ~5 krad; the host CPU and RAM crash every ~212 rad, one host per two GPUs (NVL72). At 650 km behind 10 mm that is ~10 corruptions and ~4.5 crashes per GPU per year.

**Restarts.** A crash stops the whole synchronous group (the fleet in synchronous training, one node with DiLoCo, one model replica in inference), which rolls back to its last checkpoint. With Young's optimal checkpoint period, the lost share is *√(2 C λ) + λ R + λ_SDC t_step*, with *λ* the group's crash rate, *C* = 30 s to write a checkpoint, *R* = 5 min to restart and *t_step* = 10 s to replay a step after a detected corruption. *C* and *R* are set so that Meta's ground failure rate for Llama 3 (one interruption every ~3 h on 16k GPUs) gives its reported ~90 % effective training time. Useful compute is multiplied by *1 − waste*. Waste grows faster than the group, so useful compute peaks: limit `radiation_restarts` = *d(useful compute)/dN* ≤ 1. For one synchronous station of 100 kW cells with 2.5 kg/GPU, the peak is at ~12 MW at 700 km, ~22 MW at 600 km, ~47 MW at 500 km and ~100 MW at 420 km. Uncorrectable HBM errors count as crashes (`uecc_restart_fraction` = 1): the dominant term.

**Solar cells.** The catalogue's degradation per year holds at 600 km SSO and scales with the square root of the dose behind a 0.2 mm cover glass (damage saturates): 2.5 %/year for silicon at 600 km, ~5 %/year at 1,000 km, ~13 %/year at 1,400 km.

## Known simplifications

- Circular orbits, no J2 drift in the 3D view, cylindrical shadow.
- Single-law stiffness; real wings depend on boom design and tension.
- Costs are order-of-magnitude (GPU list prices, 1,000 USD/kg bus, 3 %/year operations).
- Debris flux is a coarse table to recalibrate with ESA MASTER.
- Radiation: AP8/AE8 are static 1970s-era models (AP9/AE9 give somewhat different numbers); no cosmic rays, no solar flares, no latch-up; single-event rates come from one Google TPU test and are applied to NVIDIA parts; sphere shielding geometry.
- No cost for in-orbit assembly beyond the 12 % structure overhead.
