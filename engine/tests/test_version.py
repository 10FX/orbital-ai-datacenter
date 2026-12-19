"""Catalogue fingerprint: same canonical text and hash as web/src/engine/version.ts."""

import json
import re
from pathlib import Path

from orbitalsim import load_catalog, load_presets
from orbitalsim.version import canonical_json, fingerprint_of, js_number, stamp

ROOT = Path(__file__).resolve().parents[2]
# Same text as FIXTURE in web/src/engine/__tests__/version.test.ts.
FIXTURE = (
    '{"b":[1.0,0.1,1e-6,1e-7,1e21,1.5e21,1e20,-0.0,123456789012,0.30000000000000004,-2.5e-8,"é\\"\\n\\u0001"],'
    '"a":{"z":null,"y":true,"x":2.5,"w":[]}}'
)


def test_numbers_are_written_like_javascript():
    cases = {
        1.0: "1",
        0.1: "0.1",
        1e-6: "0.000001",
        1e-7: "1e-7",
        1e21: "1e+21",
        1e20: "100000000000000000000",
        -0.0: "0",
        2.5e-8: "2.5e-8",
    }
    for x, want in cases.items():
        assert js_number(x) == want, x
    assert js_number(123456789012) == "123456789012"
    assert js_number(-1234.5) == "-1234.5"


def test_fixture_matches_typescript():
    v = json.loads(FIXTURE)
    assert canonical_json(v) == (
        '{"a":{"w":[],"x":2.5,"y":true,"z":null},"b":[1,0.1,0.000001,1e-7,1e+21,1.5e+21,100000000000000000000,0,'
        '123456789012,0.30000000000000004,-2.5e-8,"é\\"\\n\\u0001"]}'
    )
    assert fingerprint_of(v) == "d493ac1774c2"


def test_key_order_and_spacing_do_not_matter():
    cat = load_catalog()
    reordered = json.loads(json.dumps(dict(reversed(list(cat.items()))), indent=4))
    assert fingerprint_of(reordered) == fingerprint_of(cat)
    assert re.fullmatch(r"[0-9a-f]{12}", fingerprint_of(cat))


def test_reference_results_carry_the_stamp(monkeypatch):
    from orbitalsim import export

    monkeypatch.setattr(export, "verdict_cases", lambda presets, cat: {})  # the slow part, tested elsewhere
    monkeypatch.setattr(export, "project_designs", lambda: [])
    cat = load_catalog()
    out = export.reference_results(load_presets()[:1], cat)
    s = stamp(cat)
    for k in ("catalog_version", "catalog_fingerprint", "engine_version"):
        assert out[k] == s[k]


def test_changelog_mentions_the_catalogue_version():
    """Bumping data/catalog.json's "version" needs an entry in docs/ASSUMPTIONS-CHANGELOG.md."""
    version = load_catalog()["version"]
    text = (ROOT / "docs" / "ASSUMPTIONS-CHANGELOG.md").read_text(encoding="utf-8")
    assert re.search(rf"catalogue {re.escape(version)}\b", text), f"docs/ASSUMPTIONS-CHANGELOG.md has no entry for catalogue {version}"
