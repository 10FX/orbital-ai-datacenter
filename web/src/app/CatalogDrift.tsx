// One sober line under a result that was computed with another catalogue than the one this page
// uses (engine/version.ts): a design file, a shared link or the published optimiser front.
import { catalogChanged } from "../engine/version";
import { tr } from "../i18n/tr";

export default function CatalogDrift({ fingerprint, version, className = "muted" }: { fingerprint: string | null | undefined; version?: string | null; className?: string }) {
  if (!catalogChanged(fingerprint)) return null;
  const which = version ? `${version} (${fingerprint})` : String(fingerprint);
  return (
    <p className={`cat-drift ${className}`}>
      {tr(`Computed with catalogue ${which}; the catalogue has changed since, so live figures may differ.`, `Calculé avec le catalogue ${which} ; le catalogue a changé depuis, les chiffres recalculés peuvent différer.`)}
    </p>
  );
}
