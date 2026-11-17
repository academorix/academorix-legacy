/*
 * The athlete character picker's gate and its pure rules (docs/plans/mobile-revamp-map-2026-11-16.md
 * P3; rules/ATHLETE-CHARACTERS-DAY1.md).
 *
 * The picker needs three things from the build lane that are NOT in the repo yet:
 *   1. a `character` field on `AvatarConfig` (packages/academorix/domain/src/avatar-config.ts has
 *      style, head, skin, hair, expression, background and extras only) and on the athlete wire shape;
 *   2. the 32-key athlete character asset set and its map in packages/academorix/brand;
 *   3. the wrapper props on the kit's `Avatar` / `Face` that draw a picked character.
 * Until all three land the picker shows its unavailable state and nothing is saved: this file never
 * invents the field, never lists keys and bundles no picture. When they land, flip `available` by
 * reading the real asset map here, and pass the keys and a draw function to `CharacterPickerView`.
 */

/** What is still missing, for the unavailable state and the hand-over. */
export const CHARACTER_MISSING = [
  "AvatarConfig.character",
  "brand athlete character asset map (32 keys)",
  "Avatar/Face character props",
] as const;

/** False until the build lane lands the field, the asset map and the wrapper props. */
export const CHARACTER_PICKER_AVAILABLE = false as boolean;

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
 * pick, a pick of what is already stored, and a move back to initials from nothing never ask.
 */
export function needsAskAgain(stored: string | null, next: string | null): boolean {
  return stored !== null && stored !== next;
}
