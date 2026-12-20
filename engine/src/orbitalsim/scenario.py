"""Scenario = satellite design -> node (satellite or assembled station) -> fleet -> workload.

Python twin of ``web/src/engine/scenario.ts``.
"""

from __future__ import annotations

import copy
import math
from typing import Any

from .catalog import Catalog, find
from .orbit import debris_losses_per_year, neighbour_distance_km
from .radiation import restart_waste
from .reliability import mean_capacity
from .rules import classify, closeness
from .satellite import evaluate_satellite
from .station import station_mode_hz, station_truss

INF = float("inf")


def _lim(id_, label, group, value, limit, unit, scales, detail, approx=True, inverse=False) -> dict:
    """One limit; its kind and blocking modes come from the catalogue rules (``classify``)."""
    if inverse:
        ratio = limit / value if value > 0 else INF
    else:
        ratio = value / limit if limit > 0 else INF
    return dict(
        id=id_,
        label=label,
        group=group,
        value=value,
        limit=limit,
        unit=unit,
        ratio=ratio,
        scales=scales,
        detail=detail,
        approx=approx,
        soft=False,
        kind="physics",
        blocks=[],
    )


def step_seconds(wl: dict, gpus: float, pf_per_gpu: float, cat: Catalog) -> float:
    """Seconds per training step of a group of ``gpus`` that processes one batch (6 x active params x tokens)."""
    tokens = cat["networking"]["batch_tokens_m"] * 1e6
    return 6 * wl["params_t"] * 1e12 * wl["active_fraction"] * tokens / (max(1, gpus) * pf_per_gpu * 1e15 * wl["mfu"])


def diloco_replica_factor(replicas: int, cat: Catalog) -> float:
    """Compute-efficiency factor of DiLoCo with M replicas: 1 / (1 + k log2(M)^2)."""
    k = cat["networking"].get("diloco_replica_penalty", 0.0)
    return 1.0 / (1.0 + k * math.log2(max(1, replicas)) ** 2)


def hidden_width(wl: dict, cat: Catalog) -> float:
    """Hidden width d of the model, from its active parameters: N_active ~ coeff x d^3 (12 L d^2, L ~ d / 128)."""
    coeff = cat["networking"]["pipeline"]["d_model_coeff"]
    return (wl["params_t"] * 1e12 * wl["active_fraction"] / coeff) ** (1 / 3)


def pipeline_plan(wl: dict, node_gpus: float, nodes: int, min_gpus: int, provided: float, pf_step: float, cat: Catalog) -> dict:
    """Model split in pipeline stages across k nodes, replicas synced with SparseLoCo (MODEL.md §31).

    Each node sends the activations of every token forward and their gradients backward (16-bit, hidden
    width d) at each step; if the lasers cannot carry them, the activations are projected to 1/8 of their
    width (Heterogeneous SparseLoCo), which costs ~20 % more tokens for the same loss.
    """
    net = cat["networking"]
    P = net["pipeline"]
    k = max(1, math.ceil(min_gpus / max(1, node_gpus)))
    groups = nodes // k
    if groups < 1:
        return dict(
            feasible=False,
            k=k,
            groups=0,
            required=0.0,
            eff=1.0,
            step_s=0.0,
            sync_gbit=0.0,
            interval_s=0.0,
            domain=node_gpus * nodes,
            compressed=False,
        )
    step_s = step_seconds(wl, k * node_gpus, pf_step, cat)
    act_gbit = 2 * net["batch_tokens_m"] * 1e6 * hidden_width(wl, cat) * P["act_bits"] / 1e9
    shard_gbit = (groups - 1) * wl["params_t"] * 1e12 / k * net["sparseloco_bits_per_param"] / 1e9
    shard = shard_gbit / (net["diloco_sync_steps"] * step_s)
    window = step_s * P["comm_window"]
    required = act_gbit / window + shard
    compressed = provided < required
    if compressed:
        act_gbit *= P["compression_keep"]
        required = act_gbit / window + shard
    m = max(P["microbatches"], 4 * k)  # at least 4 microbatches per stage
    eff = m / (m + k - 1)  # pipeline bubble
    eff *= (groups * k) / nodes  # nodes left over cannot form a replica
    if groups > 1:
        eff *= net["diloco_efficiency"] * diloco_replica_factor(groups, cat)
    if compressed:
        eff *= P["compressed_efficiency"]
    return dict(
        feasible=True,
        k=k,
        groups=groups,
        required=required,
        eff=eff,
        step_s=step_s,
        sync_gbit=act_gbit + shard_gbit / net["diloco_sync_steps"],
        interval_s=step_s,
        domain=k * node_gpus,
        compressed=compressed,
    )


def training_flops(wl: dict) -> float:
    """Training FLOPs: 6 x active parameters x tokens."""
    return 6 * wl["params_t"] * 1e12 * wl["active_fraction"] * wl["tokens_t"] * 1e12


def train_pflops_per_gpu(gpu: dict, wl: dict) -> float:
    """Dense training PFLOPS of one GPU for a model that runs ``fp4_fraction`` of its FLOPs in FP4."""
    f = max(0.0, min(1.0, wl.get("fp4_fraction", 0.0)))
    return 1 / ((1 - f) / gpu["pflops_fp8"] + f / gpu["pflops_fp4_train"])


def satellite_limits(sat: dict, sc: dict, cat: Catalog) -> list[dict]:
    L = cat["limits"]
    launcher = find(cat["launchers"], sc["satellite"]["launcher"])
    g = sat["geometry"]
    z = sat["sizing"]
    checked = []
    # Parts the user sized by hand are checked against what the loads need.
    if not z["solar_kw"]["auto"]:
        checked.append(
            _lim(
                "power_supply",
                "Solar array supply (end of life)",
                "power",
                1,
                sat["power"]["supply_ratio"],
                "×",
                False,
                "Installed array vs. need.",
            )
        )
    if not z["battery_kwh"]["auto"]:
        checked.append(
            _lim(
                "battery_energy",
                "Battery energy",
                "power",
                z["battery_kwh"]["required"],
                z["battery_kwh"]["installed"],
                "kWh",
                False,
                "Eclipse + reserve.",
            )
        )
    if not z["adcs_units"]["auto"]:
        a = sat["adcs"]
        cap = (a["units"] - 1) * find(cat["adcs"], sat["parts"]["adcs"])["momentum_nms"] if a["units"] > 1 else 0
        checked.append(
            _lim(
                "adcs_momentum", "Attitude control momentum", "structure", a["momentum_nms"], cap, "N·m·s", True, "Quarter-orbit momentum."
            )
        )
    # Body-mounted radiators sit on the bus walls: their area cannot exceed what the bus offers.
    rad = find(cat["radiators"], sc["satellite"]["radiator"])
    if rad.get("body_area_factor"):
        v = sat["volume_l"]
        bus_m3 = max(0.0, v["raw"] - v["solar"] - v["radiators"]) / cat["structure"]["stowed_fill_factor"] / 1000
        wall = rad["body_area_factor"] * bus_m3 ** (2 / 3)
        checked.append(
            _lim(
                "body_radiator_area",
                "Body-mounted radiator area",
                "thermal",
                sat["area_m2"]["radiators"],
                wall,
                "m²",
                True,
                "One-sided panels on the bus walls; beyond that, radiators must be deployed.",
            )
        )
    return checked + [
        _lim(
            "launch_mass",
            f"Launcher mass ({launcher['name']})",
            "launch",
            sat["mass_kg"]["total"] / 1000,
            launcher["payload_t"],
            "t",
            True,
            "Satellite mass against launcher capacity to LEO.",
            approx=False,
        ),
        _lim(
            "launch_volume",
            f"Fairing volume ({launcher['name']})",
            "launch",
            sat["volume_l"]["packed"] / 1000,
            launcher["usable_volume_m3"],
            "m³",
            True,
            "Stowed volume against usable fairing volume.",
        ),
        _lim(
            "solar_wing_stiffness",
            "Solar wing stiffness",
            "structure",
            g["wing_mode_hz"],
            L["min_first_mode_hz"],
            "Hz",
            True,
            "First bending mode of each wing (1/L^2).",
            inverse=True,
        ),
        _lim(
            "radiator_stiffness",
            "Radiator wing stiffness",
            "structure",
            g["rad_mode_hz"],
            L["min_first_mode_hz"],
            "Hz",
            True,
            "Same law for radiators.",
            inverse=True,
        ),
        _lim(
            "solar_wing_count",
            "Solar wings per satellite",
            "structure",
            sc["satellite"]["solar_wings"],
            L.get("max_solar_wings", INF),
            "wings",
            False,
            "Wings on one satellite (on each module of an assembled one); the ISS flies eight.",
            approx=False,
        ),
        _lim(
            "deployed_area",
            "Deployed area vs. heritage",
            "structure",
            sat["area_m2"]["total"],
            L["max_deployed_area_heritage_m2"],
            "m²",
            True,
            "ISS arrays ~3,000 m2.",
        ),
        _lim(
            "junction_temp",
            "GPU junction temperature",
            "thermal",
            sat["thermal"]["junction_k"] - 273.15,
            sat["thermal"]["junction_max_k"] - 273.15,
            "°C",
            False,
            "Radiator T + loop drop.",
        ),
        _lim(
            "propellant",
            "Propellant fraction",
            "orbit",
            sat["propulsion"]["propellant_kg"] / sat["mass_kg"]["total"],
            L["max_propellant_fraction"],
            "",
            False,
            "Drag makeup over the lifetime.",
        ),
        _lim(
            "debris_sat",
            "Debris impacts (≥1 cm) over lifetime",
            "orbit",
            sat["kpi"]["debris_hits_lifetime"],
            L["max_expected_debris_hits_lifetime"],
            "hits",
            True,
            "Untrackable impacts.",
        ),
        _lim(
            "tid_lifetime",
            "Total ionising dose over lifetime (x2 margin)",
            "radiation",
            sat["radiation"]["design_krad"],
            sat["radiation"]["tid_tolerance_krad"],
            "krad",
            False,
            "Trapped-belt dose behind the shield, x2 design margin, vs. where COTS HBM starts to fail.",
        ),
        *wear_limits(sat, sc, cat),
    ]


def wear_limits(sat: dict, sc: dict, cat: Catalog) -> list[dict]:
    """Limits on what wears out over the life: dead GPUs, latch-up, solder fatigue, atomic oxygen, obsolescence."""
    L = cat["limits"]
    rel = sat["reliability"]
    d = sc["satellite"]
    out = [
        _lim(
            "eol_capacity",
            "GPUs still working at end of life",
            "wear",
            rel["capacity_eol"],
            L["min_eol_capacity"],
            "",
            False,
            "Share of the powered GPU slots still filled at end of life (deaths from heat, dose, latch-up; spares; servicing).",
            inverse=True,
        ),
        _lim(
            "latchup",
            "Heavy-ion latch-up losses",
            "wear",
            rel["latchup_per_gpu_yr"] * 100,
            L["max_latchup_per_gpu_year"] * 100,
            "%/yr",
            False,
            "Galactic heavy ions short a chip unless the power is cut within a millisecond.",
        ),
        _lim(
            "ao_erosion",
            "Atomic oxygen erosion of the array films",
            "wear",
            rel["ao_erosion_um"],
            rel["ao_allowed_um"],
            "µm",
            False,
            "Protected films still erode a little under the atomic-oxygen flux.",
        ),
    ]
    if rel["cycles_per_yr"] > 0:
        out.append(
            _lim(
                "thermal_cycling",
                "Solder fatigue (eclipse power cycles)",
                "wear",
                rel["cycling_damage"],
                L["max_cycling_damage"],
                "",
                False,
                "Eclipse power cycles against the Coffin-Manson life of the solder joints.",
            )
        )
    econ = cat["economics"].get("economic_life_years")
    if econ and d["lifetime_years"] > econ:
        out.append(
            _lim(
                "obsolescence",
                "Physical life vs. economic life",
                "economics",
                d["lifetime_years"],
                econ,
                "years",
                False,
                "Past the economic life the GPUs are obsolete; the cost is not spread beyond it.",
            )
        )
    return out


def evaluate_scenario(sc: dict[str, Any], cat: Catalog) -> dict[str, Any]:
    s = sc["satellite"]
    sat = evaluate_satellite(s, cat)
    wl = find(cat["models"], sc["workload"])
    gpu = find(cat["gpus"], s["gpu"])
    isl = find(cat["isl_terminals"], s["isl"])
    launcher = find(cat["launchers"], s["launcher"])
    net = cat["networking"]
    SL = cat["limits"]["station"]

    is_station = sc["node"]["type"] == "station"
    cells = max(1, sc["node"]["cells"]) if is_station else 1
    overhead = 1 + SL["structure_overhead"] if is_station else 1
    node_mass = sat["mass_kg"]["total"] * cells * overhead
    node_area = sat["area_m2"]["total"] * cells
    g = sat["geometry"]
    span = math.sqrt(node_area) if is_station else max(g["wing_length_m"] * 2, g["rad_length_m"] * 2)
    per_launch = max(0, sat["launch"]["per_launch"])
    node_launches = math.ceil(cells * overhead / per_launch) if per_launch > 0 else INF
    node = dict(
        type=sc["node"]["type"],
        cells=cells,
        gpus=sat["perf"]["gpus"] * cells,
        power_kw=sat["power"]["compute_kw"] * cells,
        mass_kg=node_mass,
        area_m2=node_area,
        span_m=span,
        isl_gbps=sat["perf"]["isl_gbps"] * cells,
        launches=node_launches,
    )

    nodes = max(1, sc["fleet"]["planes"] * sc["fleet"]["per_plane"])
    if is_station:
        launches = node_launches * nodes
    else:
        launches = math.ceil(nodes / per_launch) if per_launch > 0 else INF
    fleet = dict(
        nodes=nodes,
        gpus=node["gpus"] * nodes,
        power_mw=node["power_kw"] * nodes / 1000,
        mass_t=node_mass * nodes / 1000,
        launches=launches,
        launch_years=launches / launcher["launches_per_year"],
        neighbour_km=neighbour_distance_km(sc, cat),
        pflops_fp8=sat["perf"]["pflops_fp8"] * cells * nodes,
        pflops_fp4=sat["perf"]["pflops_fp4"] * cells * nodes,
    )

    min_gpus = math.ceil(wl["params_t"] * 1e12 * wl["bytes_per_param"] / (gpu["hbm_gb"] * 1e9))
    fits = node["gpus"] >= min_gpus
    required, eff_factor, feasible = 0.0, 1.0, True
    # Gradient exchange from first principles: bits moved per sync, and how often.
    pf_step = train_pflops_per_gpu(gpu, wl)

    def ring(n: int) -> float:
        return 2 * (n - 1) / max(1, n)

    step_s, sync_gbit, sync_interval_s = 0.0, 0.0, 0.0
    strategy = sc["strategy"]
    # Laser terminals fail too: the link must still carry the traffic at end of life.
    provided = node["isl_gbps"] * sat["reliability"]["isl_alive_eol"]
    domain = fleet["gpus"]
    if nodes == 1:
        feasible = fits
        note = (
            "Single node: training stays inside the node."
            if fits
            else "The model does not fit in this node and there is no other node to share it with."
        )
    elif fits and strategy == "diloco":
        # Outer gradients of every parameter, 4-bit, once every H inner steps, streamed over the interval.
        step_s = step_seconds(wl, node["gpus"], pf_step, cat)
        sync_gbit = ring(nodes) * wl["params_t"] * 1e12 * net["diloco_bits"] / 1e9
        sync_interval_s = net["diloco_sync_steps"] * step_s
        required = sync_gbit / sync_interval_s
        eff_factor = net["diloco_efficiency"] * diloco_replica_factor(nodes, cat)
        domain = node["gpus"]
        note = "Each node holds a full replica; DiLoCo sends 4-bit outer gradients once every H inner steps."
    elif fits and strategy in ("sparseloco", "pipeline"):
        # SparseLoCo: top-k 3 % of the outer gradients, 2-bit values plus indices, gathered from every other replica.
        step_s = step_seconds(wl, node["gpus"], pf_step, cat)
        sync_gbit = (nodes - 1) * wl["params_t"] * 1e12 * net["sparseloco_bits_per_param"] / 1e9
        sync_interval_s = net["diloco_sync_steps"] * step_s
        required = sync_gbit / sync_interval_s
        eff_factor = net["diloco_efficiency"] * diloco_replica_factor(nodes, cat)
        domain = node["gpus"]
        note = "Each node holds a full replica; SparseLoCo sends 3 % of the outer gradients (2-bit) once every H inner steps."
    elif fits:
        # Data parallel: every step, all gradients in a ring all-reduce, within a window of the step.
        step_s = step_seconds(wl, fleet["gpus"], pf_step, cat)
        sync_gbit = ring(nodes) * wl["params_t"] * 1e12 * net["grad_bits"] / 1e9
        sync_interval_s = step_s
        required = sync_gbit / (step_s * net["dp_comm_window"])
        note = "Synchronous data-parallel training across nodes: every GPU exchanges gradients every step."
    elif strategy == "pipeline":
        pp = pipeline_plan(wl, node["gpus"], nodes, min_gpus, provided, pf_step, cat)
        feasible = pp["feasible"]
        required, eff_factor, domain = pp["required"], pp["eff"], pp["domain"]
        step_s, sync_gbit, sync_interval_s = pp["step_s"], pp["sync_gbit"], pp["interval_s"]
        note = (
            f"The model is split in pipeline stages over {pp['k']} nodes ({pp['groups']} replicas synced with SparseLoCo); "
            + ("activations projected to 1/8 of their width." if pp["compressed"] else "activations sent uncompressed.")
            if feasible
            else f"The model needs {pp['k']} nodes per pipeline and the fleet has fewer."
        )
    else:
        required = net["sync_gbps_per_gpu"] * node["gpus"]
        feasible = fleet["gpus"] >= min_gpus
        note = "The model does not fit in one node: it must be split across nodes, which needs datacenter-class bandwidth between them."
    bw_factor = min(1.0, provided / required) if required > 0 else 1.0
    # Failure domain hit by one radiation-induced crash: the synchronous group that must roll back.
    if nodes == 1:
        domain = node["gpus"]
    rw = restart_waste(domain, sat["radiation"], cat, "training")
    # An array that cannot carry the load throttles the GPUs.
    power_factor = min(1.0, sat["power"]["supply_ratio"])
    # MFU falls a few % per doubling of the synchronous group (more parallelism, longer collectives); the models' MFU is read at ref_gpus.
    ms = net["mfu_scale"]
    scale_factor = min(ms["max"], max(ms["min"], 1 - ms["per_doubling"] * math.log2(max(1, domain) / ms["ref_gpus"])))
    efficiency = wl["mfu"] * scale_factor * eff_factor * bw_factor * rw["goodput"] * power_factor if feasible else 0.0
    flops = training_flops(wl)
    pf_per_gpu = train_pflops_per_gpu(gpu, wl)
    rate = fleet["gpus"] * pf_per_gpu * 1e15 * efficiency * cat["economics"]["availability"]
    days0 = flops / rate / 86400 if rate > 0 else None
    # GPUs die during the run: average the slots still filled over its length (two passes; a run
    # longer than the life is capped at the life).
    gpu_capacity = 1.0
    if days0 is not None:
        for _ in range(2):
            gpu_capacity = mean_capacity(sat["reliability"], min(s["lifetime_years"], days0 / gpu_capacity / 365.25))
    train_days = days0 / gpu_capacity if days0 is not None else None

    capex = sat["cost_usd"]["capex"] * cells * overhead * nodes
    rel = sat["reliability"]
    life = s["lifetime_years"]
    maintenance, robots, replaced_per_yr = 0.0, 0, 0.0
    if rel["repairable"]:
        # Robots on each node swap failed GPUs; replacements and new robots ride up with the resupplies.
        M = cat["reliability"]["maintenance"]
        host = find(cat["hosts"], sat["parts"]["host"])
        robots = max(M["min_robots"], math.ceil(M["robots_per_mw"] * node["power_kw"] / 1000))
        r = rel["rates"]
        mean_hot = r["base"] * r["af"] * (1 + r["dose_krad_yr"] * life / (2 * r["tolerance_krad"])) + r["sel"]
        replaced_per_yr = node["gpus"] * mean_hot
        robot_unit = M["robot_usd"] + M["robot_mass_kg"] * launcher["usd_per_kg"]
        gpu_unit = (
            gpu["price_usd"]
            + host["usd_per_gpu"]
            + (gpu["mass_kg"] + host["kg_per_gpu"]) * (1 + M["packaging_mass_fraction"]) * launcher["usd_per_kg"]
        )
        maintenance = (robots * robot_unit * (1 + M["robot_failures_per_year"] * life) + replaced_per_yr * life * gpu_unit) * nodes
    # Funded renewals buy and launch the whole fleet again at each end of life.
    renewals = max(0, sc.get("renewals") or 0)
    total = (sat["cost_usd"]["total"] * cells * overhead * nodes + maintenance) * (1 + renewals)
    amort_years = min(life, cat["economics"].get("economic_life_years", life)) * (1 + renewals)
    per_mw_20y = total / fleet["power_mw"] * (20 / amort_years) if fleet["power_mw"] > 0 else 0.0
    per_useful_mw_20y = per_mw_20y / max(1e-9, rel["capacity_mean"])

    limits = satellite_limits(sat, sc, cat)
    if is_station:
        limits += [
            _lim(
                "station_span",
                "Station span (truss bending mode)",
                "assembly",
                span,
                station_truss(cat)["max_span_m"],
                "m",
                True,
                f"First bending mode {station_mode_hz(cat, span) * 1000:.1f} mHz at this span.",
            ),
            _lim(
                "station_mass",
                "Assembly experience (ISS mass)",
                "assembly",
                node_mass / 1000,
                SL["iss_mass_t"],
                "t",
                True,
                "ISS ~420 t.",
            ),
            _lim(
                "station_debris",
                "Modules lost to debris per year",
                "orbit",
                debris_losses_per_year(s["altitude_km"], node_area, sat["mass_kg"]["total"], cat),
                SL["max_modules_lost_per_year"],
                "modules/yr",
                True,
                "Untracked debris that destroys a cell, against about one replacement flight a year.",
            ),
        ]
    if True:
        limits.append(
            _lim(
                "radiation_restarts",
                "Radiation restarts (marginal compute)",
                "radiation",
                rw["marginal"],
                1.0,
                "",
                True,
                "Crashes from protons roll back the whole synchronous group; above 1, more GPUs give less compute.",
            )
        )
    if (nodes > 1 or not fits) and required > 0:
        limits.append(
            _lim("isl_bandwidth", "Laser link bandwidth per node", "network", required / 1000, provided / 1000, "Tbit/s", True, note)
        )
    if nodes > 1:
        # One terminal per distinct neighbour, including adjacent orbital planes.
        f = sc["fleet"]
        ports = min(2, nodes - 1) if f["layout"] == "cluster" else min(2, f["per_plane"] - 1) + min(2, f["planes"] - 1)
        limits.append(
            _lim(
                "isl_terminals",
                "Simultaneous optical links per node",
                "network",
                ports,
                round(s["isl_count"] * cells),
                "",
                False,
                "Each neighbour needs one terminal at both ends.",
                False,
            )
        )
        limits.append(
            _lim(
                "isl_range",
                "Laser link range to neighbour",
                "network",
                fleet["neighbour_km"],
                isl["range_km"],
                "km",
                False,
                "Nearest node distance.",
            )
        )
        spans = cat["limits"].get("min_cluster_spacing_spans")
        if sc["fleet"]["layout"] == "cluster" and spans:
            limits.append(
                _lim(
                    "cluster_spacing",
                    "Formation spacing vs. node size",
                    "orbit",
                    spans * span / 1000,
                    sc["fleet"]["cluster_spacing_km"],
                    "km",
                    True,
                    "Nodes flying in formation must stay several spans apart.",
                )
            )
    if not fits and nodes == 1:
        limits.append(
            _lim(
                "model_fit",
                f"Model fits in one node ({wl['name']})",
                "workload",
                min_gpus,
                node["gpus"],
                "GPUs",
                False,
                "HBM capacity.",
                approx=False,
            )
        )
    # The run needs the whole fleet: it starts when the last node is up, and the first node launched retires first.
    window_years = max(0.0, life * (1 + renewals) - fleet["launch_years"])
    if train_days is not None:
        limits.append(
            _lim(
                "training_window",
                "Training within the fleet's life",
                "workload",
                train_days,
                window_years * 365.25,
                "days",
                False,
                "From the last launch to the retirement of the first node launched (plus funded renewals).",
            )
        )
    limits += [
        _lim(
            "launch_cadence",
            "Launch cadence",
            "launch",
            fleet["launch_years"],
            sc["deploy_years"],
            "years",
            True,
            "Launches needed / launches per year.",
        ),
        _lim("budget", "Budget", "economics", total / 1e9, sc["budget_usd"] / 1e9, "B USD", True, "Hardware + launch + operations."),
    ]
    classify(limits, cat)
    limits.sort(key=lambda lim: -closeness(lim))
    return {
        "sat": sat,
        "node": node,
        "fleet": fleet,
        "workload": dict(
            id=wl["id"],
            name=wl["name"],
            kind="training",
            min_gpus_per_replica=min_gpus,
            fits_in_node=fits,
            required_gbps_per_node=required,
            provided_gbps_per_node=provided,
            efficiency=efficiency,
            mfu_scale=scale_factor,
            flops=flops,
            step_s=step_s,
            sync_gbit=sync_gbit,
            sync_interval_s=sync_interval_s,
            pflops_per_gpu=pf_per_gpu,
            gpu_capacity=gpu_capacity,
            train_days=train_days,
            feasible=feasible,
            note=note,
        ),
        "radiation": dict(domain_gpus=domain, **rw),
        "cost_usd": dict(
            capex=capex,
            maintenance=maintenance,
            total=total,
            per_mw_20y=per_mw_20y,
            per_useful_mw_20y=per_useful_mw_20y,
            vs_ground=per_useful_mw_20y / cat["economics"]["ground_usd_per_mw_20y"],
        ),
        "maintenance": dict(robots_per_node=robots, gpus_replaced_per_node_yr=replaced_per_yr),
        "limits": limits,
        "first": limits[0] if limits else None,
    }


CELL_LEVEL = {"launch_mass", "launch_volume", "solar_wing_stiffness", "radiator_stiffness", "deployed_area", "debris_sat", "adcs_momentum"}


def scaling_walls(sc: dict[str, Any], cat: Catalog, max_size: int | None = None) -> list[dict]:
    """Grow GPUs per satellite (or cells per station) until each limit binds. Sorted from first wall hit."""
    station = sc["node"]["type"] == "station"
    upper = max_size or (100000 if station else 20000)
    # A growing satellite gets more, shorter wings: always the most one satellite may carry (rule ``solar_wing_count``,
    # the ISS flies eight), whatever the design started with.
    wings = cat["limits"].get("max_solar_wings", sc["satellite"]["solar_wings"])

    def make(size: int) -> dict:
        out = copy.deepcopy(sc)
        out["fleet"]["planes"] = out["fleet"]["per_plane"] = 1
        if station:
            out["node"]["cells"] = size
        else:
            out["satellite"]["gpu_count"] = size
            out["satellite"]["solar_wings"] = wings
        return out

    cell_kw = evaluate_satellite(sc["satellite"], cat)["power"]["compute_kw"]

    def kw(size: int) -> float:
        if station:
            return cell_kw * size
        return evaluate_satellite({**sc["satellite"], "gpu_count": size, "solar_wings": wings}, cat)["power"]["compute_kw"]

    probe = [
        lim
        for lim in evaluate_scenario(make(1), cat)["limits"]
        if lim["scales"] and lim["kind"] != "programme" and not (station and lim["id"] in CELL_LEVEL)
    ]

    def ratio_at(size: int, id_: str) -> float:
        for lim in evaluate_scenario(make(size), cat)["limits"]:
            if lim["id"] == id_:
                return lim["ratio"]
        return 0.0

    walls = []
    for l0 in probe:
        id_ = l0["id"]
        if ratio_at(1, id_) > 1:
            walls.append(dict(id=id_, label=l0["label"], group=l0["group"], max_size=0, max_power_kw=0.0, soft=l0["soft"]))
            continue
        if ratio_at(upper, id_) <= 1:
            walls.append(dict(id=id_, label=l0["label"], group=l0["group"], max_size=None, max_power_kw=None, soft=l0["soft"]))
            continue
        lo, hi = 1, upper
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if ratio_at(mid, id_) <= 1:
                lo = mid
            else:
                hi = mid
        walls.append(dict(id=id_, label=l0["label"], group=l0["group"], max_size=lo, max_power_kw=kw(lo), soft=l0["soft"]))
    walls.sort(key=lambda w: INF if w["max_size"] is None else w["max_size"])
    return walls


def first_hard_wall(walls: list[dict]) -> dict | None:
    """The first wall physics imposes (heritage markers skipped)."""
    return next((w for w in walls if not w["soft"]), None)
