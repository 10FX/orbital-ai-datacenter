"""Exports: flat JSON of results, reference values for cross-checking, and CZML for CesiumJS."""

from __future__ import annotations

import copy
import json
import math
from datetime import UTC, datetime, timedelta
from typing import Any

from .catalog import Catalog, data_dir
from .montecarlo import monte_carlo, wall_monte_carlo
from .orbit import fleet_slots, slot_position_eci
from .scenario import evaluate_scenario
from .version import stamp

# Values compared between the Python and TypeScript engines (dotted paths in the result).
REFERENCE_KEYS = [
    "sat.power.compute_kw",
    "sat.power.array_bol_kw",
    "sat.thermal.radiator_area_m2",
    "sat.mass_kg.total",
    "sat.mass_kg.structure",
    "sat.mass_kg.propellant",
    "sat.volume_l.packed",
    "sat.area_m2.total",
    "sat.geometry.wing_mode_hz",
    "sat.orbit.eclipse_min",
    "sat.orbit.inclination_deg",
    "sat.kpi.kg_per_kw",
    "sat.kpi.l_per_kw",
    "sat.kpi.m2_per_kw",
    "sat.cost_usd.total",
    "sat.launch.per_launch",
    "node.mass_kg",
    "node.span_m",
    "fleet.gpus",
    "fleet.launches",
    "fleet.power_mw",
    "workload.efficiency",
    "workload.train_days",
    "workload.min_gpus_per_replica",
    "cost_usd.total",
    "sat.radiation.shield_mm",
    "sat.radiation.dose_rad_per_yr",
    "sat.radiation.design_krad",
    "sat.radiation.saa_share",
    "sat.radiation.interrupts_per_gpu_yr",
    "sat.radiation.solar_degradation_per_year",
    "radiation.goodput",
    "radiation.marginal",
    "sat.power.housekeeping_kw",
    "sat.power.supply_ratio",
    "sat.mass_kg.host",
    "sat.mass_kg.pmad",
    "sat.mass_kg.adcs",
    "sat.adcs.momentum_nms",
    "sat.adcs.units",
    "sat.thermal.radiator_temp_k",
    "sat.battery.required_kwh",
    "sat.cost_usd.bus",
    "workload.flops",
    "workload.pflops_per_gpu",
    "workload.gpu_capacity",
    "workload.required_gbps_per_node",
    "workload.step_s",
    "workload.sync_gbit",
    "radiation.domain_gpus",
    "sat.thermal.junction_k",
    "sat.thermal.junction_bol_k",
    "sat.reliability.capacity_eol",
    "sat.reliability.capacity_mean",
    "sat.reliability.gpu_failures_per_yr",
    "sat.reliability.cycling_damage",
    "sat.reliability.ao_erosion_um",
    "sat.reliability.isl_alive_eol",
    "sat.perf.gpus_installed",
    "cost_usd.maintenance",
    "cost_usd.per_useful_mw_20y",
]


def _sig(x: Any, digits: int = 10) -> Any:
    if isinstance(x, float) and math.isfinite(x) and x != 0:
        return float(f"{x:.{digits}g}")
    return x


def project_designs() -> list[dict]:
    """Reconstructed designs of known projects (data/projects.json), trained on the closed-frontier class."""
    data = json.loads((data_dir() / "projects.json").read_text(encoding="utf-8"))
    out = []
    for pr in data["projects"]:
        if pr.get("design"):
            sc = copy.deepcopy(pr["design"])
            sc["id"] = f"project_{pr['id']}"
            out.append(sc)
    return out


def bom_variants(presets: list[dict], cat: Catalog) -> list[dict]:
    """Extra cases that exercise the v2 bill of materials (parts chosen and sized by hand, other chips, other models)."""
    base = next(p for p in presets if p["id"] == "ref_100kw")
    out = []

    def variant(id_: str, workload: str | None = None, **sat: Any) -> None:
        sc = copy.deepcopy(base)
        sc["id"] = id_
        sc["satellite"].update(sat)
        if workload:
            sc["workload"] = workload
        out.append(sc)

    variant("bom_undersized", solar_kw=90, radiator_m2=60, battery_kwh=10, adcs="rw_hr16", adcs_count=2)
    variant(
        "bom_oversized",
        solar_kw=200,
        radiator_m2=200,
        battery_kwh=80,
        adcs="cmg_large",
        adcs_count=4,
        downlink="optical_ground",
        downlink_count=2,
    )
    variant("bom_mi455x", workload="kimi_k31_pro", gpu="mi455x", gpu_count=40, avionics="smallsat_avionics")
    variant("bom_h100", workload="deepseek_v41_flash", gpu="h100", gpu_count=8, solar_wings=2)
    variant("bom_tpu_v7", workload="mistral_large_4", gpu="tpu_v7", gpu_count=120, host="tpu_host")
    variant("bom_b300", workload="next_frontier_1e28", gpu="b300", gpu_count=60)
    # Wear: spares + robotic servicing; and a hot, low, inclined design with no latch-up cutoff that cycles every eclipse.
    variant("wear_serviced", spare_gpu_fraction=0.3, maintenance="robotic")
    variant(
        "wear_exposed",
        latchup_protection=False,
        orbit="inclined",
        inclination_deg=53,
        altitude_km=420,
        eclipse_load_fraction=0,
        lifetime_years=7,
        radiator_temp_k=362,
    )
    return out


def get_path(obj: Any, path: str) -> Any:
    for key in path.split("."):
        obj = obj[key]
    return obj


VERDICT_SAMPLES = 40
VERDICT_SEED = 7


def verdict_cases(presets: list[dict], cat: Catalog) -> dict:
    """The shared verdict (rules.py) of presets, project designs and designs decoded from the announced
    design space, in both verdict modes: the TS grid and NSGA-II must give the same answers."""
    import random

    from .constellation import decode, design_space
    from .rules import VERDICT_MODES, verdict

    base = next(p for p in presets if p["id"] == "hybrid_diloco")
    space = design_space("announced", cat)
    rng = random.Random(VERDICT_SEED)  # the standard library's generator: the same draws on every machine

    def verdicts(sc: dict) -> dict:
        res = evaluate_scenario(sc, cat)
        return {m: {"feasible": v["feasible"], "blocking": v["blocking"]} for m in VERDICT_MODES for v in [verdict(res, m)]}

    out = {sc["id"]: {"scenario": sc, "verdicts": verdicts(sc)} for sc in presets + project_designs()}
    # Random designs are rarely feasible: keep the first half feasible (beyond heritage), half not.
    feasible, other = [], []
    while len(feasible) < VERDICT_SAMPLES // 2 or len(other) < VERDICT_SAMPLES // 2:
        sc = decode([rng.random() for _ in space], space, base)
        v = verdicts(sc)
        bucket = feasible if v["beyond_heritage"]["feasible"] else other
        if len(bucket) < VERDICT_SAMPLES // 2:
            bucket.append((sc, v))
    for i, (sc, v) in enumerate(feasible + other):
        sc["id"] = f"search_{i:02d}"
        out[sc["id"]] = {"scenario": sc, "verdicts": v}
    return out


def strategy_variants(presets: list[dict]) -> list[dict]:
    """Extra cases for the SparseLoCo and compressed pipeline strategies (MODEL.md §31)."""
    by_id = {p["id"]: p for p in presets}
    out = []
    for preset, strategy in (
        ("hybrid_diloco", "sparseloco"),
        ("constellation_sync", "pipeline"),  # compressed: the lasers are short
        ("suncatcher_cluster", "pipeline"),  # uncompressed: short-range optics
        ("ref_100kw", "pipeline"),  # one node: nothing exchanged
    ):
        if preset not in by_id:
            continue
        sc = copy.deepcopy(by_id[preset])
        sc["id"] = f"{preset}__{strategy}"
        sc["strategy"] = strategy
        out.append(sc)
    return out


def reference_results(presets: list[dict], cat: Catalog) -> dict:
    out = {}
    for p in presets + bom_variants(presets, cat) + strategy_variants(presets) + project_designs():
        res = evaluate_scenario(p, cat)
        # 10 significant digits: the last bits differ between machines (libm), the TS test checks 1e-6.
        vals = {k: _sig(get_path(res, k)) for k in REFERENCE_KEYS}
        vals["limits_order"] = [lim["id"] for lim in res["limits"]]
        out[p["id"]] = {"scenario": p, "values": vals}
    return {
        "$comment": "Generated by `orbitalsim reference`. The TS engine test compares itself to these values; "
        "verdicts: feasible + blocking limits per verdict mode, which the TS grid and NSGA-II must reproduce. "
        "catalog_fingerprint: the catalogue these values were computed with (orbitalsim/version.py).",
        **stamp(cat),
        "cases": out,
        "verdicts": verdict_cases(presets, cat),
        "montecarlo": montecarlo_cases(presets, cat),
        "montecarlo_walls": montecarlo_wall_cases(presets, cat),
    }


# Presets the Monte-Carlo twin check runs (n = 40, seed = 1): one satellite, a 100 MW assembled satellite,
# and a fleet of assembled satellites synced with DiLoCo, like the optimiser's picks.
MC_PRESETS = ("ref_100kw", "station_100mw", "hybrid_diloco")


def montecarlo_cases(presets: list[dict], cat: Catalog, n: int = 40, seed: int = 1) -> dict:
    out = {}
    for p in presets:
        if p["id"] not in MC_PRESETS:
            continue
        mc = monte_carlo(p, cat, n=n, seed=seed)
        out[p["id"]] = {
            "n": n,
            "seed": seed,
            "draws": [
                {
                    "knobs": {k: _sig(v, 12) for k, v in d["knobs"].items()},
                    "out": {k: _sig(v) for k, v in d["out"].items()},
                    "feasible": d["feasible"],
                    "blocking": d["blocking"],
                }
                for d in mc["draws"]
            ],
            "success": mc["summary"]["success"],
        }
    return out


def montecarlo_wall_cases(presets: list[dict], cat: Catalog, n: int = 12, seed: int = 1) -> dict:
    """First scaling wall of the reference satellite under the first draws (a few, it is slow)."""
    out = {}
    for p in presets:
        if p["id"] != "ref_100kw":
            continue
        mc = wall_monte_carlo(p, cat, n=n, seed=seed)
        out[p["id"]] = {
            "n": n,
            "seed": seed,
            "draws": [{"wall_kw": _sig(d["wall_kw"]), "wall_id": d["wall_id"]} for d in mc["draws"]],
        }
    return out


def _json_default(x: Any) -> Any:
    if isinstance(x, float) and (math.isinf(x) or math.isnan(x)):
        return None
    raise TypeError(type(x))


def dumps(obj: Any) -> str:
    def clean(o: Any) -> Any:
        if isinstance(o, float) and (math.isinf(o) or math.isnan(o)):
            return None
        if isinstance(o, dict):
            return {k: clean(v) for k, v in o.items()}
        if isinstance(o, list):
            return [clean(v) for v in o]
        return o

    return json.dumps(clean(obj), indent=2, ensure_ascii=False)


def to_czml(sc: dict, cat: Catalog, hours: float = 2.0, step_s: float = 60.0, epoch: datetime | None = None) -> list[dict]:
    """CZML document with one sampled position per node (inertial frame) for CesiumJS."""
    epoch = epoch or datetime(2027, 1, 1, tzinfo=UTC)
    end = epoch + timedelta(hours=hours)
    iso = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")  # noqa: E731
    doc: list[dict] = [
        {
            "id": "document",
            "name": sc.get("name", "scenario"),
            "version": "1.0",
            "clock": {"interval": f"{iso(epoch)}/{iso(end)}", "currentTime": iso(epoch), "multiplier": 60},
        }
    ]
    n = int(hours * 3600 / step_s)
    for slot in fleet_slots(sc, cat):
        samples: list[float] = []
        for k in range(n + 1):
            t = k * step_s
            x, y, z = slot_position_eci(slot, t, cat)
            samples += [t, x * 1000, y * 1000, z * 1000]
        doc.append(
            {
                "id": f"node-{slot['plane']}-{slot['index']}",
                "availability": f"{iso(epoch)}/{iso(end)}",
                "point": {"pixelSize": 6, "color": {"rgba": [255, 200, 80, 255]}},
                "path": {
                    "width": 1,
                    "leadTime": 0,
                    "trailTime": 3000,
                    "material": {"solidColor": {"color": {"rgba": [120, 180, 255, 120]}}},
                },
                "position": {"epoch": iso(epoch), "referenceFrame": "INERTIAL", "cartesian": samples},
            }
        )
    return doc
