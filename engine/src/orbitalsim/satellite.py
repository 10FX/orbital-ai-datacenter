"""Budgets of one satellite (or one cell of an assembled station).

Python twin of ``web/src/engine/satellite.ts``. Keep both in sync: the test suite
compares them on every preset (``data/reference_results.json``).
"""

from __future__ import annotations

import math
from typing import Any

from .catalog import Catalog, find
from .orbit import air_density, debris_flux, orbit_info
from .radiation import radiation_effects, solar_degradation

BREAKDOWN_KEYS = (
    "compute",
    "shielding",
    "solar",
    "radiators",
    "thermal_loop",
    "battery",
    "isl",
    "propulsion",
    "propellant",
    "structure",
)


def evaluate_satellite(d: dict[str, Any], cat: Catalog) -> dict[str, Any]:
    gpu = find(cat["gpus"], d["gpu"])
    solar = find(cat["solar"], d["solar"])
    rad = find(cat["radiators"], d["radiator"])
    bat = find(cat["batteries"], d["battery"])
    isl = find(cat["isl_terminals"], d["isl"])
    thr = find(cat["thrusters"], d["thruster"])
    launcher = find(cat["launchers"], d["launcher"])
    ph = cat["physics"]
    pw = cat["power"]

    orbit = orbit_info(d["altitude_km"], d["orbit"], d["inclination_deg"], d["beta_worst_deg"], cat)
    radiation = radiation_effects(d, gpu, orbit["inclination_deg"], cat)
    degradation = solar_degradation(solar["degradation_per_year"], d["altitude_km"], orbit["inclination_deg"], cat)

    # ---- Power ----------------------------------------------------------
    compute_kw = d["gpu_count"] * gpu["power_kw"]
    isl_kw = d["isl_count"] * isl["power_w"] / 1000
    housekeeping_kw = pw["housekeeping_fraction"] * compute_kw
    load_kw = compute_kw + isl_kw + housekeeping_kw

    eclipse_h, sun_h = orbit["eclipse_min"] / 60, orbit["sun_min"] / 60
    eclipse_energy_kwh = load_kw * d["eclipse_load_fraction"] * eclipse_h
    reserve_kwh = housekeeping_kw * pw["safe_mode_reserve_h"]
    battery_kwh = (eclipse_energy_kwh + reserve_kwh) / bat["depth_of_discharge"]

    recharge_kw = eclipse_energy_kwh / (sun_h * bat["round_trip"]) if sun_h > 0 else 0.0
    array_eol_kw = (load_kw + recharge_kw) / pw["pmad_efficiency"]
    array_bol_kw = array_eol_kw / (1 - degradation) ** d["lifetime_years"]
    pmad_loss_kw = array_eol_kw * (1 - pw["pmad_efficiency"])
    solar_area = array_bol_kw * 1000 / (ph["solar_constant_w_m2"] * solar["efficiency"] * solar["packing"])

    # ---- Heat -----------------------------------------------------------
    heat_kw = load_kw + pmad_loss_kw
    emitted = rad["emissivity"] * ph["stefan_boltzmann"] * d["radiator_temp_k"] ** 4
    flux_w_m2 = rad["faces"] * max(1.0, emitted - rad["absorbed_w_m2_per_face"])
    radiator_area = heat_kw * 1000 / flux_w_m2
    junction_k = d["radiator_temp_k"] + cat["thermal_loop"]["chip_to_radiator_dt_k"]

    # ---- Geometry & stiffness (first mode ~ 1/L^2) ------------------------
    wings = max(1, d["solar_wings"])
    wing_length = math.sqrt(solar_area / wings * solar["aspect_ratio"])
    wing_mode = solar["ref_first_mode_hz"] * (solar["ref_wing_length_m"] / wing_length) ** 2
    rad_panels = wings
    rad_length = math.sqrt(radiator_area / rad_panels * rad["aspect_ratio"])
    rad_width = rad_length / rad["aspect_ratio"]
    rad_mode = solar["ref_first_mode_hz"] * (solar["ref_wing_length_m"] / rad_length) ** 2

    # ---- Masses (kg) ----------------------------------------------------
    m = {
        "compute": d["gpu_count"] * gpu["mass_kg"],
        "shielding": d["gpu_count"] * d["shielding_kg_per_gpu"],
        "solar": array_bol_kw * 1000 / solar["w_per_kg"],
        "radiators": radiator_area * rad["kg_per_m2"],
        "thermal_loop": heat_kw * cat["thermal_loop"]["kg_per_kw_heat"],
        "battery": battery_kwh * 1000 / bat["pack_wh_per_kg"],
        "isl": d["isl_count"] * isl["mass_kg"],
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
            + m["shielding"]
            + m["solar"]
            + m["radiators"]
            + m["thermal_loop"]
            + m["battery"]
            + m["isl"]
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

    # ---- Stowed volumes (litres) ------------------------------------------
    v = {
        "compute": d["gpu_count"] * gpu["stowed_l"],
        "shielding": d["gpu_count"] * d["shielding_kg_per_gpu"] / 2.7,
        "solar": array_bol_kw / solar["kw_per_m3_stowed"] * 1000,
        "radiators": radiator_area * rad["thickness_m"] * 1000,
        "thermal_loop": heat_kw * cat["thermal_loop"]["l_per_kw_heat"],
        "battery": battery_kwh * 1000 / bat["wh_per_l"],
        "isl": d["isl_count"] * isl["volume_l"],
        "propulsion": d["thruster_count"] * 50,
        "propellant": m["propellant"] / thr["propellant_kg_per_l"],
        "structure": compute_kw * cat["structure"]["l_per_kw_compute"],
    }
    raw = sum(v.values())
    packed = raw / cat["structure"]["stowed_fill_factor"]

    by_mass = math.floor(launcher["payload_t"] * 1000 / mass_total)
    by_volume = math.floor(launcher["usable_volume_m3"] * 1000 / packed)

    eco = cat["economics"]
    c_gpus = d["gpu_count"] * gpu["price_usd"]
    c_solar = array_bol_kw * 1000 * solar["usd_per_w"]
    c_bus = (dry - m["compute"] - m["solar"]) * eco["bus_usd_per_kg"]
    c_launch = mass_total * launcher["usd_per_kg"]
    capex = c_gpus + c_solar + c_bus + c_launch
    opex = capex * eco["opex_fraction_per_year"] * d["lifetime_years"]
    total = capex + opex
    usd_per_mw_20y = total / (compute_kw / 1000) * (20 / d["lifetime_years"]) if compute_kw > 0 else 0.0

    area_total = solar_area + radiator_area
    rack_count = max(1, math.ceil(d["gpu_count"] / gpu["gpus_per_rack"]))
    rack_vol = min(d["gpu_count"], gpu["gpus_per_rack"]) * gpu["stowed_l"] / 1000
    per_kw = (lambda x: x / compute_kw) if compute_kw > 0 else (lambda x: 0.0)

    return {
        "orbit": orbit,
        "radiation": {**radiation, "solar_degradation_per_year": degradation},
        "power": dict(
            compute_kw=compute_kw,
            isl_kw=isl_kw,
            housekeeping_kw=housekeeping_kw,
            load_kw=load_kw,
            array_eol_kw=array_eol_kw,
            array_bol_kw=array_bol_kw,
            pmad_loss_kw=pmad_loss_kw,
        ),
        "thermal": dict(
            heat_kw=heat_kw,
            flux_w_m2=flux_w_m2,
            radiator_area_m2=radiator_area,
            junction_k=junction_k,
            junction_max_k=gpu["t_junction_max_k"],
        ),
        "battery": dict(energy_kwh=battery_kwh),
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
            pflops_fp8=d["gpu_count"] * gpu["pflops_fp8"],
            pflops_fp4=d["gpu_count"] * gpu["pflops_fp4"],
            hbm_tb=d["gpu_count"] * gpu["hbm_gb"] / 1000,
            isl_gbps=d["isl_count"] * isl["gbps"],
        ),
        "launch": dict(
            per_launch_by_mass=by_mass,
            per_launch_by_volume=by_volume,
            per_launch=min(by_mass, by_volume),
            binding="mass" if by_mass <= by_volume else "volume",
        ),
        "cost_usd": dict(gpus=c_gpus, solar=c_solar, bus=c_bus, launch=c_launch, capex=capex, opex=opex, total=total),
        "kpi": dict(
            kg_per_kw=per_kw(mass_total),
            l_per_kw=per_kw(packed),
            m2_per_kw=per_kw(area_total),
            usd_per_kw=per_kw(total),
            usd_per_mw_20y=usd_per_mw_20y,
            vs_ground=usd_per_mw_20y / eco["ground_usd_per_mw_20y"],
            debris_hits_lifetime=debris_flux(d["altitude_km"], cat) * area_total / 1e6 * d["lifetime_years"],
        ),
    }
