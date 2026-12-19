// Shared links to a design: /station#s=<base64 of the URI-encoded scenario JSON>. The scenario
// carries the fingerprint of the catalogue it was shared with under "_c" (engine/version.ts), so the
// page that opens it can say when the catalogue has changed since. Links without "_c" (made before
// December 2026) open as before.
import type { Scenario } from "../engine/types";
import { CATALOG_FINGERPRINT } from "../engine/version";

const FP_KEY = "_c";

/** The payload of a #s= (or #add=) link for a scenario, stamped with the current catalogue. */
export function sharePayload(sc: Scenario): string {
  const stamped = CATALOG_FINGERPRINT === "unknown" ? sc : { ...sc, [FP_KEY]: CATALOG_FINGERPRINT };
  return btoa(encodeURIComponent(JSON.stringify(stamped)));
}

/** "#s=…" for a scenario. */
export const shareHash = (sc: Scenario) => `#s=${sharePayload(sc)}`;

/** A scenario from a link payload, without its stamp, and the fingerprint it was shared with (null if none). */
export function readSharePayload(payload: string): { scenario: Scenario; fingerprint: string | null } | null {
  try {
    const raw = JSON.parse(decodeURIComponent(atob(payload))) as Scenario & { [FP_KEY]?: unknown };
    if (!raw || typeof raw !== "object") return null;
    const { [FP_KEY]: fp, ...scenario } = raw;
    return { scenario: scenario as Scenario, fingerprint: typeof fp === "string" ? fp : null };
  } catch {
    return null;
  }
}

/** The design in a location hash ("#s=…"), if any. */
export function readShareHash(hash: string): { scenario: Scenario; fingerprint: string | null } | null {
  const h = hash.startsWith("#") ? hash.slice(1) : hash;
  return h.startsWith("s=") ? readSharePayload(h.slice(2)) : null;
}
