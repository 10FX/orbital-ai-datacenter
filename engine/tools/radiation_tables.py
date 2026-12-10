# /// script
# requires-python = ">=3.11"
# dependencies = ["spacepy>=0.6", "numpy>=1.26"]
# ///
"""Generate the trapped-radiation tables of data/catalog.json ("radiation.environment").

Run once, offline: ``uv run engine/tools/radiation_tables.py > env.json`` (~20 min on 4 cores), then paste
the JSON as ``radiation.environment`` in data/catalog.json.

Method (SHIELDOSE-like, first order):
1. AP8 (solar minimum, the worst case for protons) and AE8 (solar maximum) trapped-particle models,
   through IRBEM (SpacePy), give omnidirectional integral fluxes at ~4,000 points of a circular orbit
   (argument of latitude x longitude grid: the Earth turns under the orbit, so over a mission every
   longitude is visited evenly). Field: IGRF at the given epoch, so the South Atlantic Anomaly sits
   where it is today.
2. Dose in silicon at the centre of an aluminium spherical shell of thickness t (g/cm2): each particle
   loses energy along t (proton CSDA range from the Bethe formula, electron range from Katz-Penfold),
   then deposits S_Si(E') per g/cm2. For an isotropic field, dose = fluence x mass stopping power.
   Bremsstrahlung and straggling are ignored (electron dose is a small share behind > 3 mm in LEO).
3. The share of the proton dose received inside the SAA box (lat -50..0 deg, lon -90..+40 deg).

Galactic cosmic rays and solar particle events are not in these tables (see docs/MODEL.md).
"""

from __future__ import annotations

import ctypes
import json
import math
import sys

import numpy as np
import spacepy.coordinates as spc
import spacepy.irbempy as ib
import spacepy.time as spt

RE_KM = 6371.2
EPOCH = "2026-06-01T00:00:00"
ALTITUDES = [400, 450, 500, 550, 600, 650, 700, 750, 800, 900, 1000, 1100, 1200, 1300, 1400, 1600, 1800, 2000]
INCLINATIONS = [30, 53, 75, 98]
THICKNESS_MM = [0.2, 1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100]
RHO_AL = 2.70  # g/cm3
MEV_PER_G_TO_RAD = 1.602176634e-8

P_ENERGIES = np.geomspace(0.1, 400, 48)
E_ENERGIES = np.geomspace(0.04, 7.0, 22)


# ---- Stopping powers and ranges ---------------------------------------------------------
def bethe_proton(T, z_over_a, i_ev):
    """Proton mass stopping power, MeV cm2/g (Bethe, no shell / density correction)."""
    mp, me = 938.272, 0.510999
    gamma = 1 + T / mp
    b2 = 1 - 1 / gamma**2
    arg = 2 * me * 1e6 * b2 * gamma**2 / i_ev
    return 0.307075 * z_over_a / b2 * np.maximum(np.log(arg) - b2, 0.05)


def proton_range_table(z_over_a, i_ev):
    T = np.geomspace(0.05, 2000, 4000)
    S = bethe_proton(T, z_over_a, i_ev)
    R = np.concatenate([[T[0] / S[0] / 2], T[0] / S[0] / 2 + np.cumsum(np.diff(T) / (0.5 * (S[1:] + S[:-1])))])
    return T, R


AL = (13 / 26.98, 166.0)
SI = (14 / 28.086, 173.0)
T_AL, R_AL = proton_range_table(*AL)


def proton_residual(T, x):
    r = np.interp(np.log(T), np.log(T_AL), R_AL) - x
    out = np.where(r > R_AL[0], np.exp(np.interp(np.maximum(r, R_AL[0]), R_AL, np.log(T_AL))), 0.0)
    return out


def electron_range(E):
    """Katz-Penfold CSDA range in aluminium, g/cm2."""
    E = np.asarray(E, float)
    low = 0.412 * E ** (1.265 - 0.0954 * np.log(np.maximum(E, 1e-3)))
    high = 0.530 * E - 0.106
    return np.where(E < 2.5, low, high)


E_GRID = np.geomspace(0.01, 20, 2000)
RE_GRID = electron_range(E_GRID)
# ESTAR collisional stopping power in silicon (MeV cm2/g)
ESTAR_E = np.array([0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20])
ESTAR_S = np.array([16.4, 9.6, 4.9, 3.25, 2.3, 1.65, 1.50, 1.52, 1.62, 1.71, 1.80])


def electron_residual(E, x):
    r = np.interp(E, E_GRID, RE_GRID) - x
    return np.where(r > RE_GRID[0], np.interp(np.maximum(r, RE_GRID[0]), RE_GRID, E_GRID), 0.0)


def s_si_electron(E):
    return np.exp(np.interp(np.log(np.maximum(E, 0.01)), np.log(ESTAR_E), np.log(ESTAR_S)))


def dose_rate(energies, integral_flux, residual, s_si, x):
    """rad(Si)/s behind x g/cm2 for an omnidirectional integral spectrum J(>E)."""
    J = np.maximum.accumulate(np.maximum(integral_flux, 0)[::-1])[::-1]  # non-increasing
    # log-log interpolation on a fine grid (the trapped-particle models are tabulated coarsely)
    fine = np.geomspace(energies[0], energies[-1], 3000)
    logj = np.log(np.maximum(J, 1e-30))
    Jf = np.exp(np.interp(np.log(fine), np.log(energies), logj))
    Jf[Jf < 1e-25] = 0.0
    Ec = np.sqrt(fine[1:] * fine[:-1])
    dJ = Jf[:-1] - Jf[1:]
    Er = residual(Ec, x)
    s = np.where(Er > 0, s_si(np.maximum(Er, 1e-3)), 0.0)
    return float(np.sum(dJ * s)) * MEV_PER_G_TO_RAD  # flux above the last energy is negligible


# ---- IRBEM ------------------------------------------------------------------------------
def aep8_flux(energy, lat, lon, alt_km, whichm):
    """Omnidirectional integral flux (#/cm2/s above `energy` MeV) at many points (vectorised IRBEM call)."""
    n = len(lat)
    t = spt.Ticktock([EPOCH] * n, "ISO")
    y = spc.Coords(np.column_stack([np.full(n, 1 + alt_km / RE_KM), lat, lon]), "GEO", "sph")
    y.ticks = t
    keys = ("Kp", "Dst", "dens", "velo", "Pdyn", "ByIMF", "BzIMF", "G1", "G2", "G3", "W1", "W2", "W3", "W4", "W5", "W6")
    d = ib.prep_irbem(ticks=t, loci=y, omnivals={k: [0] * n for k in keys})
    d_c = ib.prep_ctypes(d)
    nene_max, ntime_max = d["nalp_max"], d["ntime_max"]
    E = np.zeros((2, nene_max))
    E[:, 0] = energy
    flux = np.zeros((nene_max, ntime_max), np.float64)  # Fortran order: flux(ntime_max, nene_max)
    ib.irbemlib.fly_in_nasa_aeap1(
        ctypes.c_int(n),
        d_c["sysaxes"],
        ctypes.c_int(whichm),
        ctypes.c_int(3),
        ctypes.c_int(1),
        E.ctypes.data_as(ctypes.POINTER((ctypes.c_double * 2) * nene_max)),
        d_c["iyearsat"],
        d_c["idoysat"],
        d_c["utsat"],
        d_c["xin1"],
        d_c["xin2"],
        d_c["xin3"],
        flux.ctypes.data_as(ctypes.POINTER((ctypes.c_double * ntime_max) * nene_max)),
    )
    f = flux[0, :n].copy()
    f[(f < 0) | ~np.isfinite(f) | np.isclose(f, d["badval"])] = 0.0
    return f


def orbit_points(inc_deg, n_u=72, n_lon=36):
    u = (np.arange(n_u) + 0.5) / n_u * 2 * np.pi
    lon = (np.arange(n_lon) + 0.5) / n_lon * 360 - 180
    U, LON = np.meshgrid(u, lon, indexing="ij")
    lat = np.degrees(np.arcsin(np.sin(np.radians(inc_deg)) * np.sin(U)))
    return lat.ravel(), LON.ravel()


def spectra(alt, inc):
    lat, lon = orbit_points(inc)
    saa = (lat > -50) & (lat < 0) & (lon > -90) & (lon < 40)
    p = np.array([aep8_flux(E, lat, lon, alt, 3) for E in P_ENERGIES])  # AP8 MIN
    e = np.array([aep8_flux(E, lat, lon, alt, 2) for E in E_ENERGIES])  # AE8 MAX
    return p.mean(axis=1), e.mean(axis=1), p[:, saa].sum(axis=1) / np.maximum(p.sum(axis=1), 1e-30)


def one_inclination(inc: int) -> dict:
    """All altitudes of one inclination (about 1 minute per altitude)."""
    sec_per_year = 31557600
    k = int(np.argmin(abs(P_ENERGIES - 50)))
    out: dict[str, list] = {"proton": [], "electron": [], "saa": [], "flux50": []}
    for alt in ALTITUDES:
        jp, je, saa_share = spectra(alt, inc)
        out["proton"].append(
            [
                dose_rate(P_ENERGIES, jp, proton_residual, lambda e: bethe_proton(e, *SI), t * RHO_AL / 10) * sec_per_year
                for t in THICKNESS_MM
            ]
        )
        out["electron"].append(
            [dose_rate(E_ENERGIES, je, electron_residual, s_si_electron, t * RHO_AL / 10) * sec_per_year for t in THICKNESS_MM]
        )
        out["saa"].append(float(saa_share[k]))
        out["flux50"].append(float(np.interp(math.log(50), np.log(P_ENERGIES), jp)))
        print(f"i={inc} h={alt}: p10mm={out['proton'][-1][6]:.3g} rad/yr, SAA {out['saa'][-1]:.0%}", file=sys.stderr, flush=True)
    return out


def main() -> None:
    from multiprocessing import Pool

    with Pool(len(INCLINATIONS)) as pool:
        per_inc = pool.map(one_inclination, INCLINATIONS)

    def sig(x):
        return float(f"{x:.3g}")

    out = {
        "altitudes_km": ALTITUDES,
        "inclinations_deg": INCLINATIONS,
        "thickness_mm_al": THICKNESS_MM,
        "proton_rad_per_yr": [[[sig(v) for v in row] for row in r["proton"]] for r in per_inc],
        "electron_rad_per_yr": [[[sig(v) for v in row] for row in r["electron"]] for r in per_inc],
        "saa_share_proton_50mev": [[round(v, 3) for v in r["saa"]] for r in per_inc],
        "proton_flux_50mev_cm2_s": [[sig(v) for v in r["flux50"]] for r in per_inc],
    }
    print(json.dumps(out))


if __name__ == "__main__":
    main()
