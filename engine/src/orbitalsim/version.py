"""Which assumptions a result was computed with: catalogue version, fingerprint and engine version.

Twin of ``web/src/engine/version.ts``: both give the same fingerprint for the same catalogue. The
fingerprint is the first 12 hex digits of the SHA-256 of the catalogue in canonical JSON: keys
sorted, no whitespace, numbers written the way JavaScript writes them (``1.0`` and ``1``, or
``1e-06`` and ``0.000001``, give the same text), non-finite numbers as ``null``. 12 hex digits
(48 bits) tell catalogue versions apart; they are not a security feature.
"""

import hashlib
import json
import math
from decimal import Decimal
from importlib import metadata
from typing import Any

from .catalog import Catalog


def js_number(x: float | int) -> str:
    """A number as JavaScript's ``String(x)`` writes it (shortest round-trip digits)."""
    if isinstance(x, bool):
        raise TypeError("bool is not a number")
    if isinstance(x, int) and abs(x) < 2**53:
        return str(x)
    f = float(x)
    if not math.isfinite(f):
        return "null"
    if f == 0:
        return "0"
    sign = "-" if f < 0 else ""
    t = Decimal(repr(abs(f))).as_tuple()
    digits = "".join(map(str, t.digits)).lstrip("0")
    exp = int(t.exponent)
    stripped = digits.rstrip("0")
    exp += len(digits) - len(stripped)
    digits = stripped
    k = len(digits)
    n = exp + k  # value = 0.<digits> × 10^n
    if k <= n <= 21:
        body = digits + "0" * (n - k)
    elif 0 < n <= 21:
        body = f"{digits[:n]}.{digits[n:]}"
    elif -6 < n <= 0:
        body = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        mant = digits if k == 1 else f"{digits[0]}.{digits[1:]}"
        body = f"{mant}e{'+' if e >= 0 else '-'}{abs(e)}"
    return sign + body


def canonical_json(v: Any) -> str:
    """Canonical JSON text, identical to ``canonicalJson`` in version.ts."""
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return js_number(v)
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, (list, tuple)):
        return "[" + ",".join(canonical_json(x) for x in v) + "]"
    if isinstance(v, dict):
        return "{" + ",".join(f"{json.dumps(k, ensure_ascii=False)}:{canonical_json(v[k])}" for k in sorted(v)) + "}"
    raise TypeError(f"canonical_json: cannot serialise {type(v).__name__}")


def fingerprint_of(v: Any) -> str:
    """Fingerprint of a catalogue (or any JSON value): 12 hex digits."""
    return hashlib.sha256(canonical_json(v).encode("utf-8")).hexdigest()[:12]


def engine_version() -> str:
    try:
        return metadata.version("orbitalsim")
    except metadata.PackageNotFoundError:  # pragma: no cover - source checkout without install
        from . import __version__

        return __version__


def stamp(cat: Catalog) -> dict[str, str]:
    """Keys written next to results: catalogue version and fingerprint, engine version."""
    return {"catalog_version": cat["version"], "catalog_fingerprint": fingerprint_of(cat), "engine_version": engine_version()}
