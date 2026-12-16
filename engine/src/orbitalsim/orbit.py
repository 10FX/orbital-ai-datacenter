"""Circular-orbit helpers: period, eclipses, sun-synchronous inclination, drag, debris, geometry."""

from __future__ import annotations

import math
from typing import Any

from .catalog import Catalog

DEG = math.pi / 180
R_EQ_KM = 6378.137


def sso_inclination_deg(altitude_km: float, cat: Catalog) -> float:
    """Inclination giving a 360 deg/year nodal precession (J2, circular orbit)."""
    mu, j2 = cat["physics"]["mu_km3_s2"], cat["physics"]["j2"]
    a = R_EQ_KM + altitude_km
    n = math.sqrt(mu / a**3)
    raan_rate = 2 * math.pi / (365.2422 * 86400)
    cos_i = -raan_rate / (1.5 * n * j2 * (R_EQ_KM / a) ** 2)
    return math.acos(max(-1.0, min(1.0, cos_i))) / DEG


def eclipse_fraction(altitude_km: float, beta_deg: float, earth_radius_km: float) -> float:
    """Fraction of the orbit in Earth's cylindrical shadow."""
    r = earth_radius_km + altitude_km
    beta_crit = math.asin(earth_radius_km / r)
    beta = abs(beta_deg) * DEG
    if beta >= beta_crit:
        return 0.0
    x = math.sqrt(altitude_km**2 + 2 * earth_radius_km * altitude_km) / (r * math.cos(beta))
    return math.acos(min(1.0, x)) / math.pi


def orbit_info(altitude_km: float, kind: str, inclination_deg: float, beta_worst_deg: float, cat: Catalog) -> dict:
    ph = cat["physics"]
    R, mu = ph["earth_radius_km"], ph["mu_km3_s2"]
    r = R + altitude_km
    period_s = 2 * math.pi * math.sqrt(r**3 / mu)
    inc = sso_inclination_deg(altitude_km, cat) if kind == "sso_dawn_dusk" else inclination_deg
    beta = beta_worst_deg if kind == "sso_dawn_dusk" else 0.0
    f = eclipse_fraction(altitude_km, beta, R)
    return {
        "radius_km": r,
        "period_min": period_s / 60,
        "velocity_km_s": math.sqrt(mu / r),
        "inclination_deg": inc,
        "beta_worst_deg": beta,
        "beta_critical_deg": math.asin(R / r) / DEG,
        "eclipse_fraction": f,
        "eclipse_min": f * period_s / 60,
        "sun_min": (1 - f) * period_s / 60,
    }


def air_density(altitude_km: float, cat: Catalog) -> float:
    """NRLMSIS 2.1 table at high solar activity, log-interpolated (log-extrapolated past its ends)."""
    pts = cat["physics"]["atmosphere"]["points"]
    i = 0
    while i < len(pts) - 2 and altitude_km > pts[i + 1][0]:
        i += 1
    (h0, r0), (h1, r1) = pts[i], pts[i + 1]
    t = (altitude_km - h0) / (h1 - h0)
    return math.exp(math.log(r0) + t * (math.log(r1) - math.log(r0)))


def wing_mode_hz(solar: dict, length_m: float) -> float:
    """First bending mode of a wing (or panel) of length L: f_ref (L_ref / L)^n."""
    n = solar.get("mode_length_exponent", 2)
    return solar["ref_first_mode_hz"] * (solar["ref_wing_length_m"] / max(length_m, 0.01)) ** n


def debris_flux(altitude_km: float, cat: Catalog) -> float:
    pts = cat["physics"]["debris_flux_1_10cm_per_km2_yr"]["points"]
    if altitude_km <= pts[0][0]:
        return pts[0][1]
    for (h0, f0), (h1, f1) in zip(pts, pts[1:], strict=False):
        if altitude_km <= h1:
            return f0 + (f1 - f0) * (altitude_km - h0) / (h1 - h0)
    return pts[-1][1]


def lethal_debris_cm(module_kg: float, cat: Catalog) -> float:
    """Smallest debris (cm) that destroys a module of this mass: impact energy above ~40 J per gram of the module."""
    L = cat["physics"]["debris_lethality"]
    v = L["impact_velocity_km_s"] * 1000
    projectile_kg = 2 * L["specific_energy_j_per_g"] * 1000 * module_kg / (v * v)
    return (6 * projectile_kg / (math.pi * L["projectile_density_kg_m3"])) ** (1 / 3) * 100


def debris_losses_per_year(altitude_km: float, area_m2: float, module_kg: float, cat: Catalog) -> float:
    """Modules lost per year: the >=1 cm flux, thinned to the lethal size (flux ~ d^-k), on the exposed area."""
    d = max(1.0, lethal_debris_cm(module_kg, cat))
    return debris_flux(altitude_km, cat) * d ** -cat["physics"]["debris_lethality"]["size_exponent"] * area_m2 / 1e6


def neighbour_distance_km(sc: dict[str, Any], cat: Catalog) -> float:
    fleet = sc["fleet"]
    nodes = fleet["planes"] * fleet["per_plane"]
    if nodes <= 1:
        return 0.0
    if fleet["layout"] == "cluster":
        return fleet["cluster_spacing_km"]
    r = cat["physics"]["earth_radius_km"] + sc["satellite"]["altitude_km"]
    if fleet["per_plane"] > 1:
        return 2 * r * math.sin(math.pi / fleet["per_plane"])
    return 2 * r * math.sin(math.pi / fleet["planes"])


def fleet_slots(sc: dict[str, Any], cat: Catalog) -> list[dict]:
    """Orbital slots (RAAN, inclination, initial argument of latitude). Sun along +X, dawn-dusk RAAN = 90 deg."""
    s = sc["satellite"]
    info = orbit_info(s["altitude_km"], s["orbit"], s["inclination_deg"], s["beta_worst_deg"], cat)
    r = info["radius_km"]
    f = sc["fleet"]
    planes, per_plane = f["planes"], f["per_plane"]
    total = planes * per_plane
    slots = []
    if f["layout"] == "cluster":
        du = (f["cluster_spacing_km"] / r) / DEG
        for i in range(total):
            slots.append(
                dict(plane=0, index=i, raan_deg=90.0, inc_deg=info["inclination_deg"], u0_deg=(i - (total - 1) / 2) * du, radius_km=r)
            )
        return slots
    dawn_dusk = s["orbit"] == "sso_dawn_dusk"
    spread = min(6.0, 40.0 / max(1, planes)) if dawn_dusk else 360.0 / planes
    for p in range(planes):
        raan = 90 + (p - (planes - 1) / 2) * spread if dawn_dusk else p * spread
        for j in range(per_plane):
            u0 = 360 * j / per_plane + 360 * f["phasing"] * p / max(1, total)
            slots.append(dict(plane=p, index=j, raan_deg=raan, inc_deg=info["inclination_deg"], u0_deg=u0, radius_km=r))
    return slots


def slot_position_eci(slot: dict, t_s: float, cat: Catalog) -> tuple[float, float, float]:
    """ECI position (km, Z = north) after t seconds on a circular orbit."""
    n = math.sqrt(cat["physics"]["mu_km3_s2"] / slot["radius_km"] ** 3)
    u = slot["u0_deg"] * DEG + n * t_s
    raan, i = slot["raan_deg"] * DEG, slot["inc_deg"] * DEG
    xo, yo = slot["radius_km"] * math.cos(u), slot["radius_km"] * math.sin(u)
    return (
        xo * math.cos(raan) - yo * math.cos(i) * math.sin(raan),
        xo * math.sin(raan) + yo * math.cos(i) * math.cos(raan),
        yo * math.sin(i),
    )
