/*
 * The athlete character picker's pure rules (cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md P3;
 * rules/ATHLETE-CHARACTERS-DAY1.md). What it builds on is in the repo: `character` on the avatar
 * config (AC-1, `@academorix/domain`), the 32-key map (AC-2, `@academorix/brand/characters`) and
 * the `character` props of `Avatar` / `Face` (drawn by `PersonAvatar`). Whether the picker can offer the grid
 * is `CHARACTER_PICKER_AVAILABLE` in `character-art.ts`: the brand pack-completeness check over the
 * generated native table, false until the image pack is copied in (ACA-1180).
 */

export type CharacterPickerStatus =
  | "ready"
  | "loading"
  | "saving"
  | "failed"
  | "offline"
  | "none"
  | "unavailable";

/**
 * The picker's state from what the screen knows. Order matters: not built beats everything, then
 * the network, then a failed save, then loading and saving; no characters to offer is "none".
 */
export function characterPickerStatus(input: {
  available: boolean;
  online: boolean;
  loading: boolean;
  saving: boolean;
  failed: boolean;
  optionCount: number;
}): CharacterPickerStatus {
  if (!input.available) return "unavailable";
  if (!input.online) return "offline";
  if (input.failed) return "failed";
  if (input.loading) return "loading";
  if (input.saving) return "saving";
  if (input.optionCount === 0) return "none";
  return "ready";
}

/**
 * A guardian with several children sees one grid per child, and nothing is picked for the family:
 * the child shown is the one chosen, else the first child who has no character yet, else the first.
 */
export function pickerChildId(
  children: readonly { id: string; character: string | null }[],
  selectedId: string | null,
): string | null {
  if (selectedId && children.some((c) => c.id === selectedId)) return selectedId;
  return (children.find((c) => c.character === null) ?? children[0])?.id ?? null;
}

/**
 * A pick replaces a character that is already stored: the app asks again first (frame 5). A first
 * pick, a pick of what is already stored, and a move back to the default from nothing never ask.
 */
export function needsAskAgain(stored: string | null, next: string | null): boolean {
  return stored !== null && stored !== next;
}
