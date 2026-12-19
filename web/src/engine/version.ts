// Which assumptions a result was computed with: the catalogue's version string, a fingerprint of its
// whole content, and the engine version. Twin of engine/src/orbitalsim/version.py: both must give the
// same fingerprint for the same catalogue (tests on a fixture in both suites, and on the real
// catalogue through data/reference_results.json).
//
// Fingerprint: the first 12 hex digits of the SHA-256 of the catalogue in canonical JSON (keys
// sorted, no whitespace, numbers written the way JavaScript writes them, so 1.0 and 1 or 1e-6 and
// 0.000001 give the same text). SHA-256 because Python has it in its standard library and it is
// well specified; written out here so the browser needs no async crypto API. 12 hex digits (48 bits)
// tell catalogue versions apart; they are not a security feature.
//
// The hashing itself is in fingerprint.ts (no imports, so the Vite config can load it).
// The live catalogue object cannot be hashed in the browser: custom parts and the visitor's
// assumption sliders change it in place. vite.config.ts hashes data/catalog.json as published, at
// build (and test) time, into __CATALOG_FINGERPRINT__.
import pkg from "../../package.json";
import { canonicalJson, fingerprintOf, sha256Hex } from "./fingerprint";

export { canonicalJson, fingerprintOf, sha256Hex };

declare const __CATALOG_FINGERPRINT__: string | undefined;
declare const __CATALOG_VERSION__: string | undefined;

/** The published catalogue this build was made with (data/catalog.json, before custom parts and sliders). */
export const CATALOG_FINGERPRINT: string = typeof __CATALOG_FINGERPRINT__ === "string" ? __CATALOG_FINGERPRINT__ : "unknown";
export const CATALOG_VERSION: string = typeof __CATALOG_VERSION__ === "string" ? __CATALOG_VERSION__ : "unknown";
/** Version of the web app and its TypeScript engine (web/package.json). */
export const ENGINE_VERSION: string = (pkg as { version: string }).version;

/** What a result was computed with. */
export interface Stamp {
  catalog: { version: string; fingerprint: string };
  engine: string;
}
export const currentStamp = (): Stamp => ({ catalog: { version: CATALOG_VERSION, fingerprint: CATALOG_FINGERPRINT }, engine: ENGINE_VERSION });

/** True when a result says which catalogue it used and it is not the current one (unknown = no claim). */
export const catalogChanged = (fingerprint: string | null | undefined): boolean =>
  typeof fingerprint === "string" && fingerprint !== "" && CATALOG_FINGERPRINT !== "unknown" && fingerprint !== CATALOG_FINGERPRINT;
