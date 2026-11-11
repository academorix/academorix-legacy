/*
 * The text filter hook (spec 055, Requirement 5.4): a post or comment that matches is held for
 * a moderator. `screenCommunityText` is the built-in filter (the academy's blocked words plus a
 * short common list); a provider-backed filter implements the same `CommunityTextFilter` and
 * the service can chain it. Matching is on normalised text, so simple disguises still match.
 */

export interface CommunityTextVerdict {
  flagged: boolean;
  /** How many blocked terms matched. Never the terms: the count is safe to log and audit. */
  hits: number;
}

export type CommunityTextFilter = (
  text: string,
  blockedWords: readonly string[],
) => CommunityTextVerdict | Promise<CommunityTextVerdict>;

/** Words held in every academy (English). Academies add their own, in any language. */
const BUILT_IN = [
  "fuck",
  "shit",
  "bitch",
  "bastard",
  "asshole",
  "dickhead",
  "retard",
  "slut",
  "whore",
  "faggot",
  "nigger",
  "kill yourself",
  "kys",
];

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};

/** Lower-case, accents and Arabic vowel marks removed, look-alike digits mapped, repeats squeezed. */
export function normaliseCommunityText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, "")
    .replace(/[013457@$]/g, (c) => LEET[c] ?? c)
    .replace(/(\p{L})\1{2,}/gu, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The built-in filter: whole-word (or whole-phrase) matches on normalised text. */
export function screenCommunityText(
  text: string,
  blockedWords: readonly string[] = [],
): CommunityTextVerdict {
  const hay = ` ${normaliseCommunityText(text)} `;
  if (hay.trim() === "") return { flagged: false, hits: 0 };
  const terms = new Set(
    [...BUILT_IN, ...blockedWords].map(normaliseCommunityText).filter((t) => t.length >= 2),
  );
  let hits = 0;
  for (const t of terms) if (new RegExp(`(^| )${escape(t)}( |$)`, "u").test(hay)) hits++;
  return { flagged: hits > 0, hits };
}
