"""Command line: `orbitalsim presets | evaluate | walls | explore | czml | reference`."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .catalog import data_dir, load_catalog, load_presets
from .export import dumps, reference_results, to_czml
from .optimize import explore, pareto
from .scenario import evaluate_scenario, scaling_walls


def _scenario(arg: str, presets: list[dict]) -> dict:
    for p in presets:
        if p["id"] == arg:
            return p
    path = Path(arg)
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    sys.exit(f"Unknown preset or file: {arg}. Try `orbitalsim presets`.")


def _fmt(x: float | None, unit: str = "", digits: int = 1) -> str:
    if x is None:
        return "—"
    return f"{x:,.{digits}f}{unit}"


def print_report(sc: dict, res: dict) -> None:
    s, n, f, w = res["sat"], res["node"], res["fleet"], res["workload"]
    print(f"\n== {sc.get('name', 'scenario')} ==")
    print(
        f"Satellite: {_fmt(s['power']['compute_kw'], ' kW')} compute, {_fmt(s['mass_kg']['total'] / 1000, ' t', 2)}, "
        f"{_fmt(s['kpi']['kg_per_kw'], ' kg/kW')}, {_fmt(s['kpi']['l_per_kw'], ' L/kW', 0)}, "
        f"{_fmt(s['kpi']['m2_per_kw'], ' m²/kW', 2)}"
    )
    print(
        f"           solar {_fmt(s['area_m2']['solar'], ' m²', 0)}, radiators {_fmt(s['area_m2']['radiators'], ' m²', 0)}, "
        f"{s['launch']['per_launch']} per launch ({s['launch']['binding']}-limited)"
    )
    print(f"Node:      {n['type']} × {n['cells']} cells, {_fmt(n['power_kw'] / 1000, ' MW', 2)}, span {_fmt(n['span_m'], ' m', 0)}")
    print(f"Fleet:     {f['nodes']} nodes, {f['gpus']:,} GPUs, {_fmt(f['power_mw'], ' MW', 1)}, {f['launches']} launches")
    if w["kind"] == "training":
        print(f"Workload:  {w['name']}: {_fmt(w['train_days'], ' days', 0)} (efficiency {w['efficiency']:.3f})")
    else:
        print(f"Workload:  {w['name']}: {_fmt(w['tokens_per_s'], ' tokens/s', 0)}")
    print(
        f"Cost:      {_fmt(res['cost_usd']['total'] / 1e9, ' B USD', 2)}, "
        f"{_fmt(res['cost_usd']['vs_ground'], '× ground', 2)} per MW over 20 years"
    )
    print("\nLimits (most constraining first):")
    for lim in res["limits"]:
        flag = "EXCEEDED" if lim["ratio"] > 1 else ("tight" if lim["ratio"] > 0.8 else "ok")
        print(
            f"  {lim['ratio']:7.2f}  {flag:8s}  {lim['label']}  ({lim['value']:.3g} / {lim['limit']:.3g} {lim['unit']})"
            f"{'  [approx]' if lim['approx'] else ''}"
        )


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="orbitalsim", description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("presets", help="list preset scenarios")
    for name in ("evaluate", "walls", "explore", "czml"):
        p = sub.add_parser(name)
        p.add_argument("scenario", help="preset id or path to a scenario JSON")
        p.add_argument("--json", action="store_true", help="machine-readable output")
    sub.add_parser("reference", help="regenerate data/reference_results.json")
    args = ap.parse_args(argv)

    cat = load_catalog()
    presets = load_presets()

    if args.cmd == "presets":
        for p in presets:
            print(f"{p['id']:22s} {p['name']}")
        return
    if args.cmd == "reference":
        out = data_dir() / "reference_results.json"
        out.write_text(dumps(reference_results(presets, cat)) + "\n", encoding="utf-8")
        print(f"wrote {out}")
        return

    sc = _scenario(args.scenario, presets)
    if args.cmd == "evaluate":
        res = evaluate_scenario(sc, cat)
        print(dumps(res)) if args.json else print_report(sc, res)
    elif args.cmd == "walls":
        walls = scaling_walls(sc, cat)
        if args.json:
            print(dumps(walls))
            return
        unit = "cells" if sc["node"]["type"] == "station" else "GPUs"
        print(f"\nGrowing {sc.get('name', 'scenario')} until each limit binds:")
        for w in walls:
            if w["max_size"] is None:
                print(f"  never in range          {w['label']}")
            else:
                print(f"  {w['max_size']:>7,} {unit:5s} {_fmt(w['max_power_kw'] / 1000, ' MW', 2):>10s}  {w['label']}")
    elif args.cmd == "explore":
        rows = explore(sc, cat)
        front = pareto(rows)
        if args.json:
            print(dumps({"rows": rows, "pareto": front}))
            return
        print(f"{len(rows)} designs, {sum(r['feasible'] for r in rows)} feasible. Pareto front (power vs cost/kW):")
        for r in front:
            print(
                f"  {r['power_kw']:7.0f} kW  {r['usd_per_kw'] / 1e3:6.0f} kUSD/kW  {r['kg_per_kw']:5.1f} kg/kW  "
                f"{r['satellite.solar']:13s} wings={r['satellite.solar_wings']} T={r['satellite.radiator_temp_k']} "
                f"{r['satellite.launcher']}  first limit: {r['first_limit']}"
            )
    elif args.cmd == "czml":
        print(json.dumps(to_czml(sc, cat)))


if __name__ == "__main__":
    main()
