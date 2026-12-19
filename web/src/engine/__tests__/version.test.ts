// The catalogue fingerprint (engine/version.ts) must match the Python twin (orbitalsim/version.py):
// the same fixture gives the same canonical text and hash in both test suites.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import reference from "../../../../data/reference_results.json";
import { CATALOG_FINGERPRINT, CATALOG_VERSION, canonicalJson, catalogChanged, fingerprintOf, sha256Hex } from "../version";

// Same text as FIXTURE in engine/tests/test_version.py.
const FIXTURE = '{"b":[1.0,0.1,1e-6,1e-7,1e21,1.5e21,1e20,-0.0,123456789012,0.30000000000000004,-2.5e-8,"é\\"\\n\\u0001"],"a":{"z":null,"y":true,"x":2.5,"w":[]}}';

describe("catalogue fingerprint", () => {
  it("SHA-256 matches the standard test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("a".repeat(1000))).toBe("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
  });
  it("canonical JSON and fingerprint of the shared fixture match Python", () => {
    const v = JSON.parse(FIXTURE);
    expect(canonicalJson(v)).toBe('{"a":{"w":[],"x":2.5,"y":true,"z":null},"b":[1,0.1,0.000001,1e-7,1e+21,1.5e+21,100000000000000000000,0,123456789012,0.30000000000000004,-2.5e-8,"é\\"\\n\\u0001"]}');
    expect(fingerprintOf(v)).toBe("d493ac1774c2");
  });
  it("the build stamps the published catalogue, whatever its key order or spacing", () => {
    const raw = readFileSync(resolve(__dirname, "../../../../data/catalog.json"), "utf-8");
    const cat = JSON.parse(raw) as { version: string };
    expect(CATALOG_FINGERPRINT).toBe(fingerprintOf(cat));
    expect(CATALOG_VERSION).toBe(cat.version);
    const reordered = Object.fromEntries(Object.entries(cat).reverse());
    expect(fingerprintOf(JSON.parse(JSON.stringify(reordered, null, 4)))).toBe(CATALOG_FINGERPRINT);
  });
  it("matches the fingerprint Python wrote in data/reference_results.json (once regenerated)", () => {
    const fp = (reference as { catalog_fingerprint?: string }).catalog_fingerprint;
    if (fp === undefined) return; // written by `orbitalsim reference` from now on
    expect(fp).toBe(CATALOG_FINGERPRINT);
  });
  it("flags only a known, different fingerprint", () => {
    expect(catalogChanged(undefined)).toBe(false);
    expect(catalogChanged("")).toBe(false);
    expect(catalogChanged(CATALOG_FINGERPRINT)).toBe(false);
    expect(catalogChanged("000000000000")).toBe(true);
  });
});
