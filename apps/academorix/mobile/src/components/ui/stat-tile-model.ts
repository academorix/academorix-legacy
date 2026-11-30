/*
 * The pure decisions of `StatTile` (src/components/ui/stat-tile.tsx), kept out of the component so they
 * are tested without rendering. No React, no native imports.
 *
 * Money never animates (AGENTS.md rule 3; ui.md "Money never animates"): an amount is a string made by
 * `formatMoney` and is always shown as plain text. `statNumberKind` returns "count" only for a whole
 * number whose caller asked for it, so a money string (or a decimal such as 7.5 hours) can never reach
 * `CountUp`, which rounds.
 */

/** What the number slot of a tile shows. */
export type StatNumberKind = "skeleton" | "count" | "text";

/** A tile's value: a number, a ready string (money, decimals, text), or null while it loads. */
export type StatValue = number | string | null;

/** How the spoken label joins the figure and the word: "3 Waiting", "Waiting: 3", "Waiting, 3". */
export type StatSpokenJoin = "space" | "colon" | "comma";

/** Loading rule: only `null` is loading; 0 and "" are real values. */
export const isStatLoading = (value: StatValue): value is null => value === null;

/**
 * Which element draws the number. `null` is a skeleton; a whole number with `count` set counts up
 * once; everything else (strings, money, decimals, or a number without `count`) is static text.
 */
export function statNumberKind(value: StatValue, count: boolean): StatNumberKind {
  if (isStatLoading(value)) return "skeleton";
  if (count && typeof value === "number" && Number.isFinite(value) && Number.isInteger(value)) {
    return "count";
  }
  return "text";
}

/** The static text of a number: `String()`, so digits are Latin in every language. */
export const statNumberText = (value: number | string): string => String(value);

/**
 * The tile's spoken label when the caller does not give one. Loading reads the bare word, so a screen
 * reader never says "null".
 */
export function statSpokenLabel(
  value: StatValue,
  label: string,
  join: StatSpokenJoin = "space",
): string {
  if (isStatLoading(value)) return label;
  const figure = statNumberText(value);
  if (join === "colon") return `${label}: ${figure}`;
  if (join === "comma") return `${label}, ${figure}`;
  return `${figure} ${label}`;
}
