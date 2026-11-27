/*
 * Letters from a name (ui.md "Avatars": "Letters from a name come from `initialsOf`"). The one rule
 * for every lettered tile, chip and crest on the web and on mobile: no React, no DOM, no library,
 * so the console (`@academorix/ui/web` re-exports it) and the mobile app (`@academorix/ui/names`)
 * read the same function.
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
