"""First bending mode of an assembled satellite (MODEL.md §26), twin of web/src/engine/station.ts.

The docked cells hang on parallel trusses of the catalogue's station truss (``limits.station.truss``), each
cantilevered from the middle of the span. The structure share of the node mass (``structure_overhead``) pays
for the trusses, so each metre of truss carries ``1 / overhead`` times its own mass in cells, whatever the
station's size: the line mass mu = m_truss (1 + 1/overhead). Rayleigh's quotient with the shape
1 - cos(pi x / 2a) (as in the assembly builder) then gives w^2 = EI_eff (pi / 2a)^4 / (2 mu (3/2 - 4/pi)),
with a the half span and EI_eff the truss bending stiffness times the joint factor.
"""

from __future__ import annotations

import math

from .catalog import Catalog

SHAPE = 1.5 - 4 / math.pi


def station_truss(cat: Catalog) -> dict:
    SL = cat["limits"]["station"]
    trusses = cat["assembly"]["trusses"]
    truss = next((x for x in trusses if x["id"] == SL.get("truss")), trusses[0])
    ro = truss["longeron_od_mm"] / 2000
    t = truss["longeron_wall_mm"] / 1000
    area_l = math.pi * 2 * ro * t
    kg_per_m = 4 * area_l * truss["density_kg_m3"] * truss["bracing_factor"]
    ei = truss["e_gpa"] * 1e9 * 4 * area_l * (truss["width_m"] / 2) ** 2 * SL["joint_ei_factor"]
    mu = kg_per_m * (1 + 1 / SL["structure_overhead"])
    floor_hz = SL["min_truss_mode_hz"]
    w = 2 * math.pi * floor_hz
    max_span = 2 * (math.pi / 2) * (ei / (2 * mu * SHAPE * w * w)) ** 0.25
    return {"id": truss["id"], "kg_per_m": kg_per_m, "ei_n_m2": ei, "mu_kg_m": mu, "floor_hz": floor_hz, "max_span_m": max_span}


def station_mode_hz(cat: Catalog, span_m: float) -> float:
    """First bending mode (Hz) of an assembled satellite of this span."""
    s = station_truss(cat)
    k = math.pi / max(1e-9, span_m)
    return math.sqrt(s["ei_n_m2"] * k**4 / (2 * s["mu_kg_m"] * SHAPE)) / (2 * math.pi)
