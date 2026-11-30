/*
 * Letters from a name (ui.md "Avatars": "Letters from a name come from `initialsOf`"). The one rule
 * for every lettered tile, chip and crest on the web, in email and on mobile: no React, no DOM, no
 * library, so the console (`@academorix/ui/web` re-exports it), the emails, the tenancy marks, the
 * shared logic package and the mobile app (`@academorix/ui/names`) read the same function.
 *
 * ONLY FOR THINGS THAT ARE NOT ONE PERSON (CTO, 27 Nov): a team, a branch, an academy or a venue
 * without a crest, the tenant mark, the mobile brand crest, a household. A person never gets letters:
 * they get `PersonAvatar` (`@academorix/ui/web`, the phone's `components/ui/person-avatar`), their
 * photo or cast character from their public id (`./person`).
 *
 * Two kinds of letters are not this rule, on purpose:
 *  - Coach Studio's board tokens (`apps/academorix/mobile/src/components/studio/board-view.tsx` and the console
 *    board) draw a player's shirt number or up to three letters of the token's own label ("GK",
 *    "LWB") on the pitch: a position on a tactics board, not an avatar, so three letters stay;
 *  - Oversight (`apps/oversight/oversight`) keeps its own until it moves onto this package (its AGENTS.md).
 */

/**
 * Up to two initials: the first letter of the first and the last word that have a letter (any
 * script: a letter is a letter), upper-cased. Never punctuation, so "Hassan, Rami" gives "HR", not
 * "H,". The Arabic article "ال" is never an initial: "عمر المري" gives "عم". A name with no letter
 * at all gives "?", so a tile never draws empty.
 */
export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w))
    .map((w) => {
      const bare = w.replace(/^[^\p{L}]+/u, "");
      return [...(/^ال\p{L}{2,}/u.test(bare) ? bare.slice(2) : bare)][0] ?? "";
    });
  const picked =
    letters.length > 1 ? [letters[0], letters[letters.length - 1]] : letters.slice(0, 1);
  return picked.join("").toLocaleUpperCase() || "?";
}

/**
 * One letter, for a tile too small for two (a crest, a chip, a map pin): the first of `initialsOf`,
 * so it follows the same rule ("الوصل" gives "و", never the article's "ا"). "?" when there is none.
 */
export function initialOf(name: string): string {
  return [...initialsOf(name)][0] ?? "?";
}
