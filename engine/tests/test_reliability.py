"""Wear over the lifetime (engine/src/orbitalsim/reliability.py)."""

import copy
import math

import pytest

from orbitalsim.catalog import load_catalog, load_presets
from orbitalsim.reliability import capacity_run
from orbitalsim.scenario import evaluate_scenario

CAT = load_catalog()
PRESETS = {p["id"]: p for p in load_presets()}


def run(**sat):
    sc = copy.deepcopy(PRESETS["ref_100kw"])
    sc["satellite"].update(sat)
    return evaluate_scenario(sc, CAT)


@pytest.mark.parametrize("rate,left", [(0.03, 0.86), (0.05, 0.78), (0.09, 0.64), (0.12, 0.55)])
def test_constant_rate_matches_the_review_table(rate, left):
    """Without dose or spares, N(5 y) = exp(-5 p): the table of docs/LIMITES-ET-SOLUTIONS.md (4.1)."""
    r = dict(base=rate, af=1.0, sel=0.0, dose_krad_yr=0.0, tolerance_krad=2.0, cold=0.25)
    assert capacity_run(r, 0.0, 5.0, 240, None)[-1] == pytest.approx(math.exp(-5 * rate), rel=1e-9)
    assert math.exp(-5 * rate) == pytest.approx(left, abs=0.015)


def test_reference_satellite_loses_about_a_fifth_of_its_gpus():
    rel = run()["sat"]["reliability"]
    assert 0.74 < rel["capacity_eol"] < 0.82
    assert 0.86 < rel["capacity_mean"] < 0.92
    assert 0.04 < rel["gpu_failures_per_yr"] < 0.05


def test_spares_restore_capacity_and_cost_mass():
    base, spared = run(), run(spare_gpu_fraction=0.3)
    assert spared["sat"]["reliability"]["capacity_eol"] > 0.99
    assert spared["sat"]["mass_kg"]["compute"] == pytest.approx(1.3 * base["sat"]["mass_kg"]["compute"])
    assert spared["sat"]["power"]["compute_kw"] == pytest.approx(base["sat"]["power"]["compute_kw"])


def test_hot_chips_die_twice_as_fast_every_ten_degrees():
    cool, hot = run(radiator_temp_k=350), run(radiator_temp_k=360)
    ratio = hot["sat"]["reliability"]["temperature_factor"] / cool["sat"]["reliability"]["temperature_factor"]
    assert 1.8 < ratio < 2.1
    assert hot["sat"]["reliability"]["capacity_eol"] < cool["sat"]["reliability"]["capacity_eol"]


def test_servicing_keeps_gpus_but_costs_robots():
    alone, serviced = run(), run(maintenance="robotic")
    assert serviced["sat"]["reliability"]["capacity_eol"] > 0.97
    assert serviced["cost_usd"]["maintenance"] > 0
    assert serviced["maintenance"]["robots_per_node"] >= CAT["reliability"]["maintenance"]["min_robots"]
    assert alone["cost_usd"]["maintenance"] == 0


def test_latchup_without_protection_breaks_the_limit():
    lim = {x["id"]: x for x in run(latchup_protection=False)["limits"]}
    assert lim["latchup"]["ratio"] > 1


def test_atomic_oxygen_is_worse_low_down():
    low = {x["id"]: x for x in run(altitude_km=400)["limits"]}["ao_erosion"]
    high = {x["id"]: x for x in run(altitude_km=600)["limits"]}["ao_erosion"]
    assert low["value"] > 10 * high["value"]


def test_eclipse_shutdowns_fatigue_the_solder():
    on = run(orbit="inclined", inclination_deg=53, eclipse_load_fraction=1)["sat"]["reliability"]
    off = run(orbit="inclined", inclination_deg=53, eclipse_load_fraction=0)["sat"]["reliability"]
    assert off["cycles_per_yr"] > 5000
    assert off["cycling_damage"] > on["cycling_damage"]


def test_radiators_are_sized_for_an_aged_coating():
    sat = run()["sat"]
    assert sat["thermal"]["absorbed_w_m2"] > CAT["radiators"][0]["absorbed_w_m2_per_face"]
    assert sat["thermal"]["junction_bol_k"] < sat["thermal"]["junction_k"]
