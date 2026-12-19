import math

from orbitalsim import load_catalog
from orbitalsim.station import station_mode_hz, station_truss


def test_largest_span_meets_the_floor():
    cat = load_catalog()
    s = station_truss(cat)
    assert math.isclose(station_mode_hz(cat, s["max_span_m"]), s["floor_hz"], rel_tol=1e-12)
    assert 700 < s["max_span_m"] < 800


def test_mode_falls_as_one_over_span_squared():
    cat = load_catalog()
    assert math.isclose(station_mode_hz(cat, 200) / station_mode_hz(cat, 400), 4, rel_tol=1e-12)


def test_rigid_joints_give_a_longer_span():
    cat = load_catalog()
    base = station_truss(cat)["max_span_m"]
    cat["limits"]["station"]["joint_ei_factor"] = 1.0
    assert math.isclose(station_truss(cat)["max_span_m"] / base, 0.8**-0.25, rel_tol=1e-12)
