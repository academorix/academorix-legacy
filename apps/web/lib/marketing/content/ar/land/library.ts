/**
 * Arabic for the "library" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  // One word only (ui.md highlight rule): the earlier three-word mark ran out of the hero's column.
  "Learn, plan, get help": "المساعدة",
};
