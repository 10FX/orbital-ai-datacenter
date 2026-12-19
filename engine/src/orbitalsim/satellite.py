"""Budgets of one satellite (or one cell of an assembled station).

Python twin of ``web/src/engine/satellite.ts``. Keep both in sync: the test suite
compares them on every preset (``data/reference_results.json``).
"""

from __future__ import annotations

import math
from typing import Any

from .catalog import Catalog, find
from .orbit import air_density, debris_flux, orbit_info, wing_mode_hz
from .radiation import radiation_effects, solar_degradation
from .reliability import evaluate_reliability
from .thermal import absorbed_bol_eol

BREAKDOWN_KEYS = (
    "compute",
    "host",
    "shielding",
    "solar",
    "radiators",
    "thermal_loop",
    "battery",
    "pmad",
    "isl",
    "downlink",
    "adcs",
    "avionics",
    "propulsion",
    "propellant",
    "structure",
)


# Floors that keep a zero hand-set solar array or radiator from dividing by zero.
MIN_AREA_M2 = 0.01
MIN_LENGTH_M = 0.01


def _given(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and x >= 0


def parts_of(d: dict[str, Any], cat: Catalog) -> dict[str, str]:
    """Part ids of a design, with the defaults v1 designs relied on."""
    gpu = find(cat["gpus"], d["gpu"])
    return {
        "host": d.get("host") or gpu["host"],
        "pmad": d.get("pmad") or cat["pmad"][0]["id"],
        "avionics": d.get("avionics") or cat["avionics"][0]["id"],
        "downlink": d.get("downlink") or cat["downlinks"][0]["id"],
        "adcs": d.get("adcs") or cat["adcs"][0]["id"],
    }


def evaluate_satellite(d: dict[str, Any], cat: Catalog) -> dict[str, Any]:
    gpu = find(cat["gpus"], d["gpu"])
    solar = find(cat["solar"], d["solar"])
    rad = find(cat["radiators"], d["radiator"])
    bat = find(cat["batteries"], d["battery"])
    isl = find(cat["isl_terminals"], d["isl"])
    thr = find(cat["thrusters"], d["thruster"])
    launcher = find(cat["launchers"], d["launcher"])
    parts = parts_of(d, cat)
    host = find(cat["hosts"], parts["host"])
    pmad = find(cat["pmad"], parts["pmad"])
    avio = find(cat["avionics"], parts["avionics"])
    dl = find(cat["downlinks"], parts["downlink"])
    cmg = find(cat["adcs"], parts["adcs"])
    dl_count = max(0, d.get("downlink_count", 1) if d.get("downlink_count") is not None else 1)
    ph = cat["physics"]
    tl = cat["thermal_loop"]
    am = cat["adcs_model"]
    # Powered-off spares fly with the working GPUs: they weigh and cost, but draw no power.
    n_inst = d["gpu_count"] * (1 + max(0.0, d.get("spare_gpu_fraction") or 0.0))
    # Radiators are sized for end of life, when UV and atomic oxygen have darkened the coating.
    flux = absorbed_bol_eol(rad, d, cat)
    absorbed = flux["eol"]
    # Panel efficiency: fins and the fluid-to-surface drop make a panel radiate less than a plate at the loop temperature.
    eps_emit = rad["emissivity"] * cat["thermal_loop"]["radiator_panel_efficiency"]

    orbit = orbit_info(d["altitude_km"], d["orbit"], d["inclination_deg"], d["beta_worst_deg"], cat)
    radiation = radiation_effects(d, gpu, orbit["inclination_deg"], cat)
    degradation = solar_degradation(solar["degradation_per_year"], d["altitude_km"], orbit["inclination_deg"], cat)

    solar_kw_set = _given(d.get("solar_kw"))
    radiator_set = _given(d.get("radiator_m2"))
    battery_set = _given(d.get("battery_kwh"))
    adcs_set = _given(d.get("adcs_count"))

    adcs_units = d["adcs_count"] if adcs_set else 4
    adcs_required = 4
    torque = momentum = 0.0
    supply_ratio = 1.0
    radiator_temp = d["radiator_temp_k"]

    # Power, heat and attitude control depend on each other: iterate a few passes.
    for _ in range(4):
        # ---- Power ---------------------------------------------------------
        gpu_kw = d["gpu_count"] * gpu["power_kw"]
        host_kw = d["gpu_count"] * host["kw_per_gpu"]
        compute_kw = gpu_kw + host_kw
        isl_kw = d["isl_count"] * isl["power_w"] / 1000
        pumps_kw = compute_kw * tl["pump_w_per_kw_heat"] / 1000
        housekeeping_kw = (avio["power_w"] + dl_count * dl["power_w"] + adcs_units * cmg["power_w"]) / 1000 + pumps_kw
        load_kw = compute_kw + isl_kw + housekeeping_kw

        eclipse_h, sun_h = orbit["eclipse_min"] / 60, orbit["sun_min"] / 60
        eclipse_energy_kwh = load_kw * d["eclipse_load_fraction"] * eclipse_h
        reserve_kwh = housekeeping_kw * cat["power"]["safe_mode_reserve_h"]
        # Size the pack for its end-of-life capacity: one charge cycle per eclipse.
        cycles = d["lifetime_years"] * 365.25 * 1440 / orbit["period_min"] if orbit["eclipse_fraction"] > 0 else 0.0
        battery_eol = max(0.5, 1 - bat.get("fade_per_1000_cycles", 0) * cycles / 1000)
        battery_required = (eclipse_energy_kwh + reserve_kwh) / bat["depth_of_discharge"] / battery_eol
        battery_kwh = d["battery_kwh"] if battery_set else battery_required

        recharge_kw = eclipse_energy_kwh / (sun_h * bat["round_trip"]) if sun_h > 0 else 0.0
        needed_eol = (load_kw + recharge_kw) / pmad["efficiency"]
        life = (1 - degradation) ** d["lifetime_years"]
        array_required_bol = needed_eol / life
        array_bol_kw = d["solar_kw"] if solar_kw_set else array_required_bol
        array_eol_kw = array_bol_kw * life
        supply_ratio = array_eol_kw / needed_eol if needed_eol > 0 else 1.0
        pmad_loss_kw = min(array_eol_kw, needed_eol) * (1 - pmad["efficiency"])
        solar_area = array_bol_kw * 1000 / (ph["solar_constant_w_m2"] * solar["efficiency"] * solar["packing"])

        # ---- Heat ----------------------------------------------------------
        heat_kw = load_kw + pmad_loss_kw
        emitted = eps_emit * ph["stefan_boltzmann"] * d["radiator_temp_k"] ** 4
        flux_w_m2 = rad["faces"] * max(1.0, emitted - absorbed)
        radiator_required = heat_kw * 1000 / flux_w_m2
        if radiator_set:
            # Fixed area: the radiator runs as hot as it must to reject the heat.
            radiator_area = max(0.0, d["radiator_m2"])
            # A zero area is a hand-set (undersized) radiator, not "auto": floor it to keep
            # the temperature finite so the junction-temperature limit reports it.
            per_face = heat_kw * 1000 / (max(radiator_area, MIN_AREA_M2) * rad["faces"]) + absorbed
            radiator_temp = (per_face / (eps_emit * ph["stefan_boltzmann"])) ** 0.25
            flux_w_m2 = heat_kw * 1000 / max(radiator_area, MIN_AREA_M2)
        else:
            radiator_area = radiator_required
            radiator_temp = d["radiator_temp_k"]

        # ---- Attitude control ------------------------------------------------
        span = max(math.sqrt(solar_area * solar["aspect_ratio"] / max(1, d["solar_wings"])), 1) * 2
        arm = am["cp_cg_offset_fraction"] * span
        v = orbit["velocity_km_s"] * 1000
        drag_t = (
            0.5
            * air_density(d["altitude_km"], cat)
            * v**2
            * ph["drag"]["cd"]
            * ph["drag"]["frontal_area_fraction"]
            * (solar_area + radiator_area)
        )
        srp_n = am["srp_n_m2"] * solar_area
        r = orbit["radius_km"] * 1000
        wing_mass = array_bol_kw * 1000 / solar["w_per_kg"] + radiator_area * rad["kg_per_m2"]
        inertia = wing_mass * span**2 / 12
        gg = 3 * (ph["mu_km3_s2"] * 1e9) / r**3 * inertia * math.sin(2 * am["gg_error_deg"] * math.pi / 180) / 2
        torque = (drag_t + srp_n) * arm + gg
        momentum = torque * (orbit["period_min"] * 60) / 4 * am["margin"]

        def units_for(u: dict, momentum: float = momentum) -> int:
            return max(4, math.ceil(momentum / u["momentum_nms"]) + 1)

        if not d.get("adcs"):
            # No part chosen: take the lightest set of wheels or gyros that stores the momentum.
            best = cat["adcs"][0]
            for u in cat["adcs"][1:]:
                if units_for(u) * u["mass_kg"] < units_for(best) * best["mass_kg"]:
                    best = u
            cmg = best
            parts["adcs"] = cmg["id"]
        adcs_required = units_for(cmg)
        if not adcs_set:
            adcs_units = adcs_required
    junction_k = radiator_temp + tl["chip_to_radiator_dt_k"]
    per_face_bol = heat_kw * 1000 / (max(radiator_area, MIN_AREA_M2) * rad["faces"]) + flux["bol"]
    junction_bol_k = min(junction_k, (per_face_bol / (eps_emit * ph["stefan_boltzmann"])) ** 0.25 + tl["chip_to_radiator_dt_k"])

    # ---- Geometry & stiffness (first mode ~ 1/L^2) ------------------------
    wings = max(1, d["solar_wings"])
    wing_length = math.sqrt(solar_area / wings * solar["aspect_ratio"])
    wing_mode = wing_mode_hz(solar, max(wing_length, MIN_LENGTH_M))
    rad_panels = wings
    rad_length = math.sqrt(radiator_area / rad_panels * rad["aspect_ratio"])
    rad_width = rad_length / rad["aspect_ratio"]
    rad_mode = wing_mode_hz(solar, max(rad_length, MIN_LENGTH_M))

    # ---- Masses (kg) ----------------------------------------------------
    m = {
        "compute": n_inst * gpu["mass_kg"],
        "host": n_inst * host["kg_per_gpu"],
        "shielding": n_inst * d["shielding_kg_per_gpu"],
        "solar": array_bol_kw * 1000 / solar["w_per_kg"],
        "radiators": radiator_area * rad["kg_per_m2"],
        "thermal_loop": heat_kw * tl["kg_per_kw_heat"],
        "battery": battery_kwh * 1000 / bat["pack_wh_per_kg"],
        "pmad": array_eol_kw * pmad["kg_per_kw"],
        "isl": d["isl_count"] * isl["mass_kg"],
        "downlink": dl_count * dl["mass_kg"],
        "adcs": adcs_units * cmg["mass_kg"],
        "avionics": avio["mass_kg"],
        "propulsion": d["thruster_count"] * thr["mass_kg"],
        "propellant": 0.0,
        "structure": 0.0,
    }

    v_m_s = orbit["velocity_km_s"] * 1000
    frontal = ph["drag"]["frontal_area_fraction"] * (solar_area + radiator_area)
    drag_n = 0.5 * air_density(d["altitude_km"], cat) * v_m_s**2 * ph["drag"]["cd"] * frontal
    dry = dv_per_year = dv_total = 0.0
    for _ in range(6):
        rest = (
            m["compute"]
            + m["host"]
            + m["shielding"]
            + m["solar"]
            + m["radiators"]
            + m["thermal_loop"]
            + m["battery"]
            + m["pmad"]
            + m["isl"]
            + m["downlink"]
            + m["adcs"]
            + m["avionics"]
            + m["propulsion"]
            + m["propellant"] * thr["tank_fraction"]
        )
        m["structure"] = cat["structure"]["factor_on_rest"] * rest
        dry = rest + m["structure"]
        dv_per_year = drag_n / (dry + m["propellant"]) * ph["seconds_per_year"]
        dv_total = dv_per_year * d["lifetime_years"] + d["extra_dv_m_s"]
        m["propellant"] = dry * (math.exp(dv_total / (thr["isp_s"] * ph["g0"])) - 1)
    m["propulsion"] += m["propellant"] * thr["tank_fraction"]  # tanks shown with the thrusters
    mass_total = dry + m["propellant"]

    # ---- Wear over the life (GPU deaths, solder fatigue, atomic oxygen) ---
    ms = cat["mission"]
    heat_capacity = ms["heat_capacity_j_kg_k"] * (
        m["radiators"] + m["thermal_loop"] + ms["compute_thermal_share"] * (m["compute"] + m["host"])
    )
    reliability = evaluate_reliability(
        d,
        gpu,
        orbit,
        radiation["dose_rad_per_yr"],
        dict(
            heat_kw=heat_kw,
            compute_kw=compute_kw,
            radiator_area_m2=radiator_area,
            absorbed_w_m2=absorbed,
            junction_k=junction_k,
            heat_capacity_j_k=heat_capacity,
        ),
        rad["faces"],
        eps_emit,
        cat,
    )

    # ---- Stowed volumes (litres) ------------------------------------------
    v = {
        "compute": n_inst * gpu["stowed_l"],
        "host": n_inst * host["l_per_gpu"],
        "shielding": n_inst * d["shielding_kg_per_gpu"] / 2.7,
        "solar": array_bol_kw / solar["kw_per_m3_stowed"] * 1000,
        "radiators": radiator_area * rad["thickness_m"] * 1000,
        "thermal_loop": heat_kw * tl["l_per_kw_heat"],
        "battery": battery_kwh * 1000 / bat["wh_per_l"],
        "pmad": array_eol_kw * pmad["l_per_kw"],
        "isl": d["isl_count"] * isl["volume_l"],
        "downlink": dl_count * dl["volume_l"],
        "adcs": adcs_units * cmg["volume_l"],
        "avionics": avio["volume_l"],
        "propulsion": d["thruster_count"] * 50,
        "propellant": m["propellant"] / thr["propellant_kg_per_l"],
        "structure": compute_kw * cat["structure"]["l_per_kw_compute"],
    }
    raw = sum(v.values())
    packed = raw / cat["structure"]["stowed_fill_factor"]

    by_mass = math.floor(launcher["payload_t"] * 1000 / mass_total)
    by_volume = math.floor(launcher["usable_volume_m3"] * 1000 / packed)

    eco = cat["economics"]
    c_gpus = n_inst * gpu["price_usd"]
    c_host = n_inst * host["usd_per_gpu"]
    c_solar = array_bol_kw * 1000 * solar["usd_per_w"]
    # Bus: priced parts at their own price, the rest (structure, radiators, battery, tanks...) per kg.
    priced = (
        avio["price_usd"]
        + dl_count * dl["price_usd"]
        + adcs_units * cmg["price_usd"]
        + array_eol_kw * pmad["usd_per_kw"]
        + heat_kw * tl["usd_per_kw_heat"]
    )
    per_kg = dry - m["compute"] - m["host"] - m["solar"] - m["avionics"] - m["downlink"] - m["adcs"] - m["pmad"] - m["thermal_loop"]
    c_bus = priced + per_kg * eco["bus_usd_per_kg"]
    c_launch = mass_total * launcher["usd_per_kg"]
    capex = c_gpus + c_host + c_solar + c_bus + c_launch
    opex = capex * eco["opex_fraction_per_year"] * d["lifetime_years"]
    total = capex + opex
    # Amortised over the physical life, but never beyond the GPUs' economic life (obsolescence).
    amort_years = min(d["lifetime_years"], eco.get("economic_life_years", d["lifetime_years"]))
    usd_per_mw_20y = total / (compute_kw / 1000) * (20 / amort_years) if compute_kw > 0 else 0.0
    usd_per_useful_mw_20y = usd_per_mw_20y / max(1e-9, reliability["capacity_mean"])

    area_total = solar_area + radiator_area
    rack_count = max(1, math.ceil(n_inst / gpu["gpus_per_rack"]))
    rack_vol = min(n_inst, gpu["gpus_per_rack"]) * gpu["stowed_l"] / 1000
    per_kw = (lambda x: x / compute_kw) if compute_kw > 0 else (lambda x: 0.0)

    return {
        "orbit": orbit,
        "radiation": {**radiation, "solar_degradation_per_year": degradation},
        "power": dict(
            gpu_kw=gpu_kw,
            host_kw=host_kw,
            compute_kw=compute_kw,
            isl_kw=isl_kw,
            housekeeping_kw=housekeeping_kw,
            load_kw=load_kw,
            array_eol_kw=array_eol_kw,
            array_bol_kw=array_bol_kw,
            pmad_loss_kw=pmad_loss_kw,
            supply_ratio=supply_ratio,
        ),
        "thermal": dict(
            heat_kw=heat_kw,
            flux_w_m2=flux_w_m2,
            radiator_area_m2=radiator_area,
            radiator_temp_k=radiator_temp,
            junction_k=junction_k,
            junction_max_k=gpu["t_junction_max_k"],
            junction_bol_k=junction_bol_k,
            absorbed_w_m2=absorbed,
        ),
        "reliability": reliability,
        "battery": dict(energy_kwh=battery_kwh, required_kwh=battery_required, eol_share=battery_eol),
        "adcs": dict(torque_mn_m=torque * 1000, momentum_nms=momentum, units=adcs_units, units_required=adcs_required),
        "sizing": dict(
            solar_kw=dict(required=array_required_bol, installed=array_bol_kw, auto=not solar_kw_set),
            radiator_m2=dict(required=radiator_required, installed=radiator_area, auto=not radiator_set),
            battery_kwh=dict(required=battery_required, installed=battery_kwh, auto=not battery_set),
            adcs_units=dict(required=adcs_required, installed=adcs_units, auto=not adcs_set),
        ),
        "parts": parts,
        "propulsion": dict(drag_n=drag_n, dv_per_year_m_s=dv_per_year, dv_total_m_s=dv_total, propellant_kg=m["propellant"]),
        "mass_kg": {**m, "total": mass_total},
        "volume_l": {**v, "raw": raw, "packed": packed},
        "area_m2": dict(solar=solar_area, radiators=radiator_area, total=area_total),
        "geometry": dict(
            wing_length_m=wing_length,
            wing_width_m=wing_length / solar["aspect_ratio"],
            wing_mode_hz=wing_mode,
            rad_panels=rad_panels,
            rad_length_m=rad_length,
            rad_width_m=rad_width,
            rad_mode_hz=rad_mode,
            racks=rack_count,
            rack_dims_m=[0.6, max(0.2, rack_vol / (0.6 * 1.068)), 1.068],
        ),
        "perf": dict(
            gpus=d["gpu_count"],
            gpus_installed=n_inst,
            pflops_fp8=d["gpu_count"] * gpu["pflops_fp8"],
            pflops_fp4=d["gpu_count"] * gpu["pflops_fp4"],
            pflops_fp4_train=d["gpu_count"] * gpu["pflops_fp4_train"],
            hbm_tb=d["gpu_count"] * gpu["hbm_gb"] / 1000,
            isl_gbps=d["isl_count"] * isl["gbps"],
        ),
        "launch": dict(
            per_launch_by_mass=by_mass,
            per_launch_by_volume=by_volume,
            per_launch=min(by_mass, by_volume),
            binding="mass" if by_mass <= by_volume else "volume",
        ),
        "cost_usd": dict(gpus=c_gpus, host=c_host, solar=c_solar, bus=c_bus, launch=c_launch, capex=capex, opex=opex, total=total),
        "kpi": dict(
            kg_per_kw=per_kw(mass_total),
            l_per_kw=per_kw(packed),
            m2_per_kw=per_kw(area_total),
            usd_per_kw=per_kw(total),
            usd_per_mw_20y=usd_per_mw_20y,
            usd_per_useful_mw_20y=usd_per_useful_mw_20y,
            vs_ground=usd_per_useful_mw_20y / eco["ground_usd_per_mw_20y"],
            debris_hits_lifetime=debris_flux(d["altitude_km"], cat) * area_total / 1e6 * d["lifetime_years"],
        ),
    }
