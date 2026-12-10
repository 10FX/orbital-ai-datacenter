"""Load the shared component catalogue and preset scenarios."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

Catalog = dict[str, Any]


def data_dir() -> Path:
    """Folder holding catalog.json / presets.json (override with ORBITALSIM_DATA)."""
    env = os.environ.get("ORBITALSIM_DATA")
    if env:
        return Path(env)
    here = Path(__file__).resolve()
    for parent in here.parents:
        candidate = parent / "data" / "catalog.json"
        if candidate.exists():
            return candidate.parent
    raise FileNotFoundError("data/catalog.json not found; set ORBITALSIM_DATA")


def load_catalog(path: str | Path | None = None) -> Catalog:
    p = Path(path) if path else data_dir() / "catalog.json"
    return json.loads(p.read_text(encoding="utf-8"))


def load_presets(path: str | Path | None = None) -> list[dict[str, Any]]:
    p = Path(path) if path else data_dir() / "presets.json"
    return json.loads(p.read_text(encoding="utf-8"))["presets"]


def find(items: list[dict[str, Any]], item_id: str) -> dict[str, Any]:
    for item in items:
        if item["id"] == item_id:
            return item
    raise KeyError(f"Unknown catalogue id: {item_id}")
