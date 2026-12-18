// The optimiser's notes quote the published study (data/pareto_frontier.json) and a few engine evaluations,
// never numbers typed by hand: they must read cleanly for every study, in both languages.
import { describe, expect, it } from "vitest";
import pareto from "../../../data/pareto_frontier.json";
import { catalog } from "../engine/catalog";
import type { VerdictMode } from "../engine/types";
import en from "../i18n/en";
import fr from "../i18n/fr";
import { frontPick, noteFigures } from "../site/figures";
import { noteFacts, paretoMode, paretoReadiness, type ParetoData } from "./pareto";

const d = pareto as unknown as ParetoData;
const engine = noteFigures();
const MODES: VerdictMode[] = ["heritage", "beyond_heritage"];

describe("optimiser notes", () => {
  for (const ready of paretoReadiness(d, catalog.rules.readiness.order))
    for (const mode of MODES)
      it(`${ready} / ${mode}`, () => {
        const f = noteFacts(d, mode, ready, engine)!;
        expect(f).not.toBeNull();
        for (const dict of [en, fr]) {
          const notes = (ready === "flown" ? dict.pareto.flownNotes : mode === "heritage" ? dict.pareto.heritageNotes : dict.pareto.beyondNotes)(f);
          expect(notes.length).toBeGreaterThan(0);
          for (const n of notes) expect(n).not.toMatch(/NaN|undefined|Infinity|null|\[object/);
        }
      });
});

describe("frontPick", () => {
  it("returns the cheapest design within the deadline, or null when the study has none", () => {
    for (const ready of paretoReadiness(d, catalog.rules.readiness.order))
      for (const mode of MODES)
        for (const days of [60, 100, 180, 365] as const) {
          const has = paretoMode(d, mode, ready).highlights.some((h) => h.label.includes(`≤ ${days} days`));
          const p = frontPick(d, days, ready, mode);
          if (!has) expect(p, `${ready}/${mode}/${days}`).toBeNull();
          else expect(p!.days, `${ready}/${mode}/${days}`).toBeLessThanOrEqual(days * 1.001);
        }
    // The flown parts (H100 class) train nothing in 60 days within the budget: no silent fallback.
    expect(frontPick(d, 60, "flown")).toBeNull();
  });
});
