"""Which catalogue figures move the headline results, and by how much.

    uv run python tools/sensitivity.py            # markdown tables on stdout
    uv run python tools/sensitivity.py --json out.json

1. Screening: every number of data/catalog.json (except physical constants and the radiation
   tables) is moved by -25 % and +25 %, one at a time. The elasticity d ln(output) / d ln(figure)
   is printed for the figures that move a headline output by more than 0.05.
2. Plausible ranges: the most uncertain hypotheses are moved to the low and high end of what
   the sources allow (same knobs as the site's Assumptions sheet, plus a few). Each output gets
   its low/high per hypothesis, and a rough combined band (log-quadrature, hypotheses taken as
   independent).
"""

from __future__ import annotations

import argparse
import copy
import json
import math

from orbitalsim.catalog import load_catalog, load_presets
from orbitalsim.scenario import evaluate_scenario, first_hard_wall, scaling_walls

SKIP_PREFIX = (
    "physics.stefan_boltzmann",
    "physics.mu_km3_s2",
    "physics.earth_radius_km",
    "physics.g0",
    "physics.seconds_per_year",
    "physics.j2",
    "physics.solar_constant_w_m2",
    "radiation.environment",
    "version",
    "assembly",
)


def headline(cat: dict, presets: dict) -> dict[str, float]:
    """The numbers the README and the landing page quote."""
    ref = evaluate_scenario(presets["ref_100kw"], cat)["sat"]
    sat_walls = scaling_walls(presets["ref_100kw"], cat)
    st = {w["id"]: w["max_power_kw"] / 1000 for w in scaling_walls(presets["station_100mw"], cat)}
    hyb = evaluate_scenario(presets["hybrid_diloco"], cat)
    return {
        "kg_per_kw": ref["kpi"]["kg_per_kw"],
        "sat_cost_vs_ground": ref["kpi"]["vs_ground"],
        "sat_first_wall_kw": first_hard_wall(sat_walls)["max_power_kw"],
        "sat_stiffness_wall_kw": next(w["max_power_kw"] for w in sat_walls if w["id"] == "solar_wing_stiffness"),
        "station_iss_mass_mw": st["station_mass"],
        "station_radiation_mw": st["radiation_restarts"],
        "station_span_mw": st["station_span"],
        "hybrid_train_days": hyb["workload"]["train_days"],
        "hybrid_cost_vs_ground": hyb["cost_usd"]["vs_ground"],
    }


def numbers(node, path=()):
    if isinstance(node, dict):
        for k, v in node.items():
            if k in ("sources", "evidence", "approx"):
                continue
            yield from numbers(v, path + (k,))
    elif isinstance(node, list):
        if node and all(isinstance(x, list) and len(x) == 2 for x in node):
            yield path, node  # a table: scale its values
            return
        for i, v in enumerate(node):
            yield from numbers(v, path + (i,))
    elif isinstance(node, (int, float)) and not isinstance(node, bool) and node != 0:
        yield path, node


def scaled(cat: dict, path: tuple, f: float) -> dict:
    c = copy.deepcopy(cat)
    n = c
    for p in path[:-1]:
        n = n[p]
    v = n[path[-1]]
    n[path[-1]] = [[x, y * f] for x, y in v] if isinstance(v, list) else v * f
    return c


def each(cat: dict, key_path: str) -> list[tuple]:
    """Every path to `key_path` in the catalogue, branching over the items of each list on the way."""
    parts = key_path.split(".")

    def walk(node, i, path):
        if isinstance(node, list) and not (node and isinstance(node[0], list)):
            return [p for j, it in enumerate(node) for p in walk(it, i, path + (j,))]
        if i == len(parts):
            return [path]
        if isinstance(node, dict) and parts[i] in node:
            return walk(node[parts[i]], i + 1, path + (parts[i],))
        return []

    return walk(cat, 0, ())


# Plausible ranges today (multipliers), with why.
RANGES = [
    ("launch_price", "launchers.usd_per_kg", 0.5, 1.5, "list prices vs. internal cost, Starship not yet priced"),
    ("solar_w_per_kg", "solar.w_per_kg", 0.8, 1.3, "roll-out wings: 100-130 W/kg (NASA requirement > 125)"),
    ("wing_stiffness", "solar.ref_first_mode_hz", 0.7, 1.4, "ROSA flight vs. pre-flight models: -20 %; designs can stiffen booms"),
    ("stiffness_law", "solar.mode_length_exponent", 1.0, 1.5, "f ~ 1/L fitted on ROSA and the ISS wings; 1/L^1.5 if booms do not grow"),
    ("stiffness_floor", "limits.min_first_mode_hz", 0.5, 1.67, "0.03 Hz (control slower than flown) to 0.1 Hz (NASA studies' upper ask)"),
    ("radiator_mass", "radiators.kg_per_m2", 0.7, 1.5, "honeycomb target 5 kg/m2; ISS panels 14 kg/m2"),
    ("absorbed_flux", "radiators.absorbed_w_m2_per_face", 0.4, 1.1, "250 W/m2 per face is a nadir-facing face; edge-on panels see ~60-120"),
    ("gpu_price", "gpus.price_usd", 0.7, 1.5, "list prices, volume discounts, space qualification"),
    ("gpu_power", "gpus.power_kw", 0.8, 1.2, "Rubin 1.8-2.3 kW announced over 2025-26"),
    ("radiation_errors", "gpus.see.hbm_uecc_rad_per_event", 1 / 3, 3, "one Google TPU proton test, applied to NVIDIA parts"),
    ("gpu_failures", "reliability.gpu.failures_per_year", 0.75, 3, "3-12 %/yr scenario (ground interruptions, Turyshev)"),
    ("mfu", "models.mfu", 0.6, 1.2, "best 2026 runs 30-40 %, fleet average 17 %"),
    ("atmosphere", "physics.atmosphere.points", 0.1, 1.7, "solar minimum to an extreme maximum (NRLMSIS)"),
    ("debris_flux", "physics.debris_flux_1_10cm_per_km2_yr.points", 1 / 3, 3, "ESA MASTER vs. NASA ORDEM, ~3x"),
    ("ground_cost", "economics.ground_usd_per_mw_20y", 0.85, 1.15, "230-300 M USD per MW over 20 years"),
]


def apply_range(cat: dict, key_path: str, m: float) -> dict:
    c = cat
    for path in each(cat, key_path):
        c = scaled(c, path, m)
    return c


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", default=None)
    ap.add_argument("--top", type=int, default=25)
    args = ap.parse_args()

    cat = load_catalog()
    presets = {p["id"]: p for p in load_presets()}
    base = headline(cat, presets)
    keys = list(base)

    rows = []
    for path, _ in numbers(cat):
        key = ".".join(map(str, path))
        if key.startswith(SKIP_PREFIX) or key.endswith(("_k", "_deg", "_km")) or ".id" in key:
            continue  # absolute temperatures, angles and altitudes are not scale parameters
        if key.endswith("efficiency") and _ * 1.25 > 1:
            continue  # an efficiency cannot pass 100 %
        try:
            lo, hi = headline(scaled(cat, path, 0.75), presets), headline(scaled(cat, path, 1.25), presets)
        except (ArithmeticError, KeyError, StopIteration, ValueError):
            continue
        el = {k: math.log(hi[k] / lo[k]) / math.log(1.25 / 0.75) if lo[k] > 0 and hi[k] > 0 else 0.0 for k in keys}
        rows.append((max(abs(v) for v in el.values()), key, el))
    rows.sort(key=lambda r: -r[0])

    ranges = []
    for name, key_path, lo_m, hi_m, why in RANGES:
        lo, hi = headline(apply_range(cat, key_path, lo_m), presets), headline(apply_range(cat, key_path, hi_m), presets)
        ranges.append(dict(name=name, figure=key_path, low=lo_m, high=hi_m, why=why, outputs={k: [lo[k], hi[k]] for k in keys}))

    band = {}
    for k in keys:
        down = math.sqrt(sum(min(0.0, math.log(min(r["outputs"][k]) / base[k])) ** 2 for r in ranges))
        up = math.sqrt(sum(max(0.0, math.log(max(r["outputs"][k]) / base[k])) ** 2 for r in ranges))
        band[k] = [base[k] * math.exp(-down), base[k] * math.exp(up)]

    print("## Elasticities (d ln output / d ln figure), figures moved by +-25 %\n")
    print("| Figure | " + " | ".join(keys) + " |")
    print("|---|" + "---|" * len(keys))
    for mx, key, el in rows[: args.top]:
        if mx < 0.05:
            break
        print(f"| `{key}` | " + " | ".join(f"{el[k]:.2f}" if abs(el[k]) >= 0.01 else "" for k in keys) + " |")
    print("\n## Plausible ranges\n")
    print("| Output | Base | " + " | ".join(r["name"] for r in ranges) + " | Combined |")
    print("|---|---|" + "---|" * (len(ranges) + 1))
    g = lambda x: f"{x:.3g}"  # noqa: E731
    for k in keys:
        cells = [
            f"{g(min(r['outputs'][k]))}-{g(max(r['outputs'][k]))}"
            if abs(math.log(max(r["outputs"][k]) / min(r["outputs"][k]))) > 0.02
            else ""
            for r in ranges
        ]
        print(f"| {k} | {g(base[k])} | " + " | ".join(cells) + f" | {g(band[k][0])}-{g(band[k][1])} |")

    if args.json:
        out = dict(
            base=base,
            band=band,
            ranges=ranges,
            elasticities=[dict(figure=k, **{o: round(v, 3) for o, v in el.items()}) for mx, k, el in rows if mx >= 0.05],
        )
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(out, fh, indent=1)


if __name__ == "__main__":
    main()
