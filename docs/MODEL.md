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
- Effective MFU = *MFU × strategy factor × min(1, provided / needed)*.
- Training time = *6 × active params × tokens / (GPUs × FLOPS × MFU_eff × availability)*. Hybrid 6 × 6 MW + DiLoCo trains the 10T MoE in ~2 months, consistent with the research figure (~12,000 Rubin, ~100 days).

## 9. Growth walls

For a satellite the engine grows the GPU count; for a station, the number of cells. For each limit that tightens with size it finds by bisection the largest size that still respects it. The walls, sorted, are the core output: *what stops you first*.

## Known simplifications

- Circular orbits, no J2 drift in the 3D view, cylindrical shadow.
- Single-law stiffness; real wings depend on boom design and tension.
- Costs are order-of-magnitude (GPU list prices, 1,000 USD/kg bus, 3 %/year operations).
- Debris flux is a coarse table to recalibrate with ESA MASTER.
- Radiation is only a shielding mass per GPU; no SEU / SDC model yet.
