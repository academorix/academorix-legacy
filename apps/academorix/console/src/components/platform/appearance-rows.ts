import type { AppearancePreference } from "@academorix/theming";

/*
 * Your settings › Appearance, the page model (ACA-2469; owner review 27 Nov). Pure, so the node tests
 * can run it. One page, no dialog: the mode once, then the colours and the text size inline, then
 * density and sidebar, each saved as the person chooses with Undo in the toast (ui.md "Settings,
 * split in two"). The colours and text size used to sit behind an "Edit appearance" dialog that showed
 * the mode a second time; that dialog is gone.
 */

/** The page's first rows, top to bottom (each row renders with `data-row="<id>"`). */
export const APPEARANCE_ROWS = ["mode", "colours", "textSize", "density", "sidebar"] as const;
export type AppearanceRowId = (typeof APPEARANCE_ROWS)[number];

/** The parts of the member's Appearance Preference the page changes. */
export type AppearanceField = "mode" | "preset" | "textSize";

export interface AppearanceChoice {
  /** What `setAppearance` saves now. */
  next: Partial<AppearancePreference>;
  /** What Undo saves back. */
  previous: Partial<AppearancePreference>;
}

/**
 * One choice on the page as the two patches `saveWithUndo(setAppearance, previous, next)` needs, or
 * null when nothing changed (no save and no "Saved" toast for picking the current value again).
 */
export function appearanceChoice<F extends AppearanceField>(
  field: F,
  current: AppearancePreference[F],
  chosen: AppearancePreference[F],
): AppearanceChoice | null {
  if (current === chosen) return null;
  return {
    next: { [field]: chosen } as Partial<AppearancePreference>,
    previous: { [field]: current } as Partial<AppearancePreference>,
  };
}
