import {
  ASSISTANT_QUALITY_MODES,
  QUALITY_MODE_TRAITS,
  type AssistantQualityMode,
  type AssistantQualityModesView,
  type QualityModeLevel,
} from "@academorix/domain";

/*
 * Settings → AI → Assistant modes (AI-L7, ACA-1515), the pure part: the draft an owner or admin
 * edits (the academy's default mode and its lock), what a save sends, and the words each card shows.
 * The view is the server's (`GET /ai/quality-modes`); the server checks and audits every save.
 */

export interface QualityModesDraft {
  academyDefault: AssistantQualityMode;
  locked: boolean;
}

export const draftOf = (view: AssistantQualityModesView): QualityModesDraft => ({
  academyDefault: view.academyDefault,
  locked: view.locked,
});

/** How many fields differ from what is saved (the save bar's count). */
export const changedCount = (saved: QualityModesDraft, draft: QualityModesDraft): number =>
  (saved.academyDefault !== draft.academyDefault ? 1 : 0) + (saved.locked !== draft.locked ? 1 : 0);

/** What a save sends: only the fields that changed; null when nothing did. */
export function qualityModesSave(
  saved: QualityModesDraft,
  draft: QualityModesDraft,
): { academyDefault?: AssistantQualityMode; locked?: boolean } | null {
  const out = {
    ...(saved.academyDefault !== draft.academyDefault
      ? { academyDefault: draft.academyDefault }
      : {}),
    ...(saved.locked !== draft.locked ? { locked: draft.locked } : {}),
  };
  return Object.keys(out).length ? out : null;
}

export type QualityTrait = "speed" | "quality" | "cost";
export const QUALITY_TRAITS: readonly QualityTrait[] = ["speed", "quality", "cost"];

/** The catalogue key of a mode's name and of its one-line description. */
export const modeLabelKey = (m: AssistantQualityMode) => `console.ai.modes.mode.${m}` as const;
export const modeDescriptionKey = (m: AssistantQualityMode) =>
  `console.ai.modes.mode.${m}.description` as const;

/** The catalogue key of a trait's name ("Speed") and of the word for its level ("Quickest"). */
export const traitLabelKey = (t: QualityTrait) => `console.ai.modes.trait.${t}` as const;
export const traitWordKey = (t: QualityTrait, level: QualityModeLevel) =>
  `console.ai.modes.trait.${t}.${level}` as const;

/** One card's rows: each trait's level (1 to 3) and the key of its word. */
export const modeTraitRows = (m: AssistantQualityMode) =>
  QUALITY_TRAITS.map((trait) => {
    const level = QUALITY_MODE_TRAITS[m][trait];
    return { trait, level, labelKey: traitLabelKey(trait), wordKey: traitWordKey(trait, level) };
  });

/** Every mode, quickest first (the server's list when it sent one, else the domain's). */
export const modesOf = (view: Pick<AssistantQualityModesView, "modes"> | null) =>
  view && view.modes.length ? view.modes : ASSISTANT_QUALITY_MODES;
