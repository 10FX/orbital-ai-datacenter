"""Wear over the lifetime: GPUs that die (heat, dose, latch-up), spares that replace them,
robots that service them, solder that fatigues, films eaten by atomic oxygen, radiator
coatings that darken.

Python twin of ``web/src/engine/reliability.ts``. Method: docs/MODEL.md, "Wear over the lifetime".
"""

from __future__ import annotations

import math
from typing import Any

from .catalog import Catalog
from .orbit import air_density

K_B_EV = 8.617333262e-5  # Boltzmann constant, eV/K
AMU_KG = 1.6605390666e-27


def latchup_inclination_factor(inclination_deg: float, cat: Catalog) -> float:
    """Galactic heavy ions reach low orbits through the geomagnetic field above ~50 deg of latitude."""
    pts = cat["reliability"]["latchup"]["inclination_factor"]
    inc = min(abs(inclination_deg), 180 - abs(inclination_deg))
    if inc <= pts[0][0]:
        return pts[0][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:], strict=False):
        if inc <= x1:
            return y0 + (y1 - y0) * (inc - x0) / (x1 - x0)
    return pts[-1][1]


def coating_delta(orbit: str, cat: Catalog) -> float:
    """Extra sunlight absorbed per radiator face once the coating has aged (end of life), W/m2."""
    c = cat["reliability"]["radiator_coating"]
    f = c["sun_view_fraction"].get(orbit, c["sun_view_fraction"]["inclined"])
    return cat["physics"]["solar_constant_w_m2"] * f * (c["alpha_eol"] - c["alpha_bol"])


def gpu_rates(d: dict, gpu: dict, junction_k: float, dose_rad_yr: float, inclination_deg: float, cat: Catalog) -> dict:
    R = cat["reliability"]
    af = math.exp(R["gpu"]["activation_ev"] / K_B_EV * (1 / R["gpu"]["ref_junction_k"] - 1 / junction_k))
    protected = 0.0 if d.get("latchup_protection") is False else R["latchup"]["protection_coverage"]
    sel = R["latchup"]["per_gpu_year_unprotected"] * latchup_inclination_factor(inclination_deg, cat) * (1 - protected)
    return dict(
        base=R["gpu"]["failures_per_year"],
        af=af,
        sel=sel,
        dose_krad_yr=dose_rad_yr / 1000,
        tolerance_krad=max(1e-6, gpu["tid_tolerance_krad"]),
        cold=R["gpu"]["cold_spare_factor"],
    )


def hot_rate(r: dict, t: float) -> float:
    """Hot (powered) failure rate at time t, per year."""
    return r["base"] * r["af"] * (1 + r["dose_krad_yr"] * t / r["tolerance_krad"]) + r["sel"]


def capacity_run(r: dict, spare: float, years: float, steps: int, interval: float | None) -> list[float]:
    """Share of the powered GPU slots filled over time (steps + 1 values); see the TS twin."""
    dt = years / steps
    k = r["dose_krad_yr"] / r["tolerance_krad"]
    a = 1.0
    c = max(0.0, spare)
    out = [a]
    for i in range(steps):
        t = i * dt
        wear = r["base"] * (dt + k * (t * dt + dt * dt / 2))
        a *= math.exp(-(wear * r["af"] + r["sel"] * dt))
        c *= math.exp(-wear * r["cold"])
        fill = min(c, 1 - a)
        a += fill
        c -= fill
        out.append(a)
        if interval is not None and interval > 0 and math.floor((i + 1) * dt / interval + 1e-9) > math.floor(i * dt / interval + 1e-9):
            a = 1.0
            c = max(0.0, spare)
    return out


def mean_capacity(rel: dict, years: float, steps: int = 48) -> float:
    """Mean of the slots filled over the first ``years`` (trapezoids)."""
    if not years > 0:
        return 1.0
    v = capacity_run(rel["rates"], rel["spare_fraction"], years, steps, rel["service_interval_years"])
    return sum((v[i] + v[i + 1]) / 2 for i in range(steps)) / steps


def evaluate_reliability(
    d: dict[str, Any], gpu: dict, orbit: dict, dose_rad_yr: float, th: dict, faces: float, emissivity: float, cat: Catalog
) -> dict[str, Any]:
    R = cat["reliability"]
    life = max(0.1, d["lifetime_years"])
    spare = max(0.0, d.get("spare_gpu_fraction") or 0.0)
    repairable = d.get("maintenance") == "robotic"
    interval = 1 / R["maintenance"]["resupply_per_year"] if repairable else None
    rates = gpu_rates(d, gpu, th["junction_k"], dose_rad_yr, orbit["inclination_deg"], cat)

    # GPUs over the life (to 1.5x, for the Orbit page).
    n = max(20, round(R["steps_per_life"] / 20) * 20)
    run = capacity_run(rates, spare, life * 1.5, n * 3 // 2, interval)
    every = n // 20
    curve = [x for i, x in enumerate(run) if i % every == 0]
    acc = 0.0
    for i in range(n):
        acc += (run[i] + run[i + 1]) / 2

    # Solder fatigue: one power cycle per eclipse (Coffin-Manson, Miner's rule).
    sb = cat["physics"]["stefan_boltzmann"]
    f = max(0.0, min(1.0, d["eclipse_load_fraction"]))
    heat_ecl = max(0.0, th["heat_kw"] - th["compute_kw"] * (1 - f))
    area = max(th["radiator_area_m2"], 0.01) * faces
    abs_ecl = th["absorbed_w_m2"] * cat["mission"]["eclipse_absorbed_fraction"]
    dt_loop = cat["thermal_loop"]["chip_to_radiator_dt_k"]
    t_rad_ecl = (heat_ecl * 1000 / area / (emissivity * sb) + abs_ecl / (emissivity * sb)) ** 0.25
    # The radiator cools towards its eclipse temperature with time constant C / (4 eps sigma T^3 A);
    # the cold-plate drop follows the chip power at once.
    t_rad = th["junction_k"] - dt_loop
    conductance = 4 * emissivity * sb * t_rad**3 * area
    tau = th["heat_capacity_j_k"] / conductance if conductance > 0 else 0.0
    ecl_s = orbit["eclipse_min"] * 60
    settle = 1 - math.exp(-ecl_s / tau) if tau > 0 else 1.0
    loop_drop = dt_loop * (1 - heat_ecl / th["heat_kw"]) if th["heat_kw"] > 0 else 0.0
    cycle_dt = max(0.0, (t_rad - t_rad_ecl) * settle + loop_drop)
    season = 0.0
    if orbit["eclipse_fraction"] > 0:
        if d["orbit"] == "sso_dawn_dusk":
            # Beta swings between its worst value and 90 deg over the year; eclipses only while beta < critical.
            x = (orbit["beta_critical_deg"] - orbit["beta_worst_deg"]) / max(1e-6, 90 - orbit["beta_worst_deg"])
            season = 1 - math.acos(max(-1.0, min(1.0, 2 * x - 1))) / math.pi
        else:
            season = 1.0
    cycles_per_yr = season * 365.25 * 1440 / orbit["period_min"]
    tc = R["thermal_cycling"]
    allowed = tc["ref_cycles"] * (tc["ref_dt_k"] / cycle_dt) ** tc["exponent"] if cycle_dt > 0 else math.inf
    damage = cycles_per_yr * life / allowed if math.isfinite(allowed) else 0.0

    # Atomic oxygen on the array films.
    ao = R["atomic_oxygen"]
    n_o = air_density(d["altitude_km"], cat) * ao["o_mass_fraction"] / (16 * AMU_KG)
    fluence = n_o * orbit["velocity_km_s"] * 1000 / 1e4 * cat["physics"]["seconds_per_year"]
    erosion_um = fluence * life * ao["erosion_yield_cm3_per_atom"] * ao["protected_yield_fraction"] * 1e4

    return dict(
        rates=rates,
        spare_fraction=spare,
        repairable=repairable,
        service_interval_years=interval,
        temperature_factor=rates["af"],
        latchup_per_gpu_yr=rates["sel"],
        gpu_failures_per_yr=hot_rate(rates, 0.0),
        gpu_failures_per_yr_eol=hot_rate(rates, life),
        capacity_eol=run[n],
        capacity_mean=acc / n,
        curve=curve,
        isl_alive_eol=math.exp(-R["isl_failures_per_year"] * (min(life, interval) if interval is not None else life)),
        cycles_per_yr=cycles_per_yr,
        cycle_dt_k=cycle_dt,
        cycles_allowed=allowed,
        cycling_damage=damage,
        ao_fluence_cm2_yr=fluence,
        ao_erosion_um=erosion_um,
        ao_allowed_um=ao["film_um"] * ao["max_eroded_fraction"],
        coating_delta_w_m2=coating_delta(d["orbit"], cat),
    )
