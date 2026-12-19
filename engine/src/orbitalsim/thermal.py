"""Orbit-averaged flux absorbed per radiator face (MODEL.md §27), twin of web/src/engine/thermal.ts.

The panel flies edge-on to the Sun with its plane containing the nadir, so each face sees the Earth with the
vertical-plate view factor: Earth infrared (absorbed with the IR emissivity), albedo and the Sun that the attitude
lets in (absorbed with the coating's solar absorptivity), plus the infrared of the satellite's own wings and structure.
"""

from __future__ import annotations

import math

from .catalog import Catalog


def earth_view_factor(altitude_km: float, cat: Catalog) -> float:
    """F = (1/pi) [atan(1/sqrt(H^2-1)) - sqrt(H^2-1)/H^2], H = (R + h)/R (vertical plate)."""
    R = cat["physics"]["earth_radius_km"]
    H = (R + altitude_km) / R
    s = math.sqrt(H * H - 1)
    return (math.atan(1 / s) - s / (H * H)) / math.pi


def absorbed_per_face(rad: dict, d: dict, cat: Catalog, alpha: float) -> float:
    env = cat["physics"]["thermal_environment"]
    S = cat["physics"]["solar_constant_w_m2"]
    F = earth_view_factor(d["altitude_km"], cat)
    sun_view = cat["reliability"]["radiator_coating"]["sun_view_fraction"]
    f_sun = sun_view.get(d["orbit"], sun_view["inclined"])
    k_alb = env["albedo_orbit_factor"].get(d["orbit"], env["albedo_orbit_factor"]["inclined"])
    ir = rad["emissivity"] * F * env["earth_ir_w_m2"]
    albedo = alpha * F * env["albedo"] * S * k_alb
    sun = alpha * S * f_sun
    return env["absorbed_scale"] * (ir + albedo + sun + rad["structure_w_m2_per_face"])


def absorbed_bol_eol(rad: dict, d: dict, cat: Catalog) -> dict:
    c = cat["reliability"]["radiator_coating"]
    bol = absorbed_per_face(rad, d, cat, c["alpha_bol"])
    eol = absorbed_per_face(rad, d, cat, c["alpha_eol"])
    return {"bol": bol, "eol": eol, "delta": eol - bol}
