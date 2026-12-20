"""Pack HYG 4.1 (Astronexus, CC BY-SA 4.0) into the orbital sky catalogue.

From web/, run python3 scripts/make_stars.py /path/to/hygdata_v41.csv
Source: https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT
Only the generated star catalogue is an adaptation of HYG.
"""
import csv
from pathlib import Path
import struct
import sys


def quantize(value, top=255):
    return round(max(0, min(1, value)) * top)


def record(row):
    # Right ascension, declination, apparent magnitude and B-V. Sorted by
    # brightness so all four graphics settings share the same buffer.
    bv = float(row["ci"] or 0.6)
    return struct.pack(
        "<HHBB",
        quantize(float(row["ra"]) / 24, 65535),
        quantize((float(row["dec"]) + 90) / 180, 65535),
        quantize((float(row["mag"]) + 2) / 10),
        quantize((bv + 0.5) / 3),
    )


with Path(sys.argv[1]).open(encoding="utf-8") as src:
    stars = [s for s in csv.DictReader(src) if s["id"] != "0" and float(s["mag"]) <= 7]
stars.sort(key=lambda s: float(s["mag"]))
Path("public/textures/hyg41.bin").write_bytes(b"".join(map(record, stars)))
print(len(stars), "stars")
