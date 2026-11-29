/**
 * Special player cards — awarded by a coach, independent of the rating. A special card is a
 * moment ("Player of the Match against Al Riffa"), not a level: it never changes the tier
 * and a Bronze player can hold one. Each kind has its own card design (the renderer switches
 * on `kind`); the text lives here so every surface names it the same way.
 *
 * They sit beside awards & certificates (`development/awards`) rather than inside them:
 * an award is a certificate template an academy edits; a special card is a fixed card design.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { SportKey } from "../sports/sports";

export type SpecialCardKind = "player_of_match" | "most_improved" | "tournament" | "graduate";

/** Display order. */
export const SPECIAL_CARD_KINDS: readonly SpecialCardKind[] = [
  "player_of_match",
  "most_improved",
  "tournament",
  "graduate",
];

export const SPECIAL_CARD_LABEL: Readonly<Record<SpecialCardKind, string>> = {
  player_of_match: "Player of the Match",
  most_improved: "Most Improved",
  tournament: "Tournament",
  graduate: "Academy Graduate",
};

/** What the coach is asked for in `title` — and whether it's required. */
export const SPECIAL_CARD_TITLE: Readonly<
  Record<SpecialCardKind, { prompt: string; required: boolean }>
> = {
  player_of_match: { prompt: "Which match? (e.g. vs Al Riffa)", required: true },
  most_improved: { prompt: "Which period? (e.g. Autumn term)", required: false },
  tournament: { prompt: "Which tournament?", required: true },
  graduate: { prompt: "Class of… (e.g. 2026)", required: false },
};

export interface SpecialCard {
  id: string;
  kind: SpecialCardKind;
  athleteId: Id<"athlete">;
  sportKey: SportKey;
  /** "vs Al Riffa", "Gulf Cup 2026", "Class of 2026" — no school or location. */
  title: string | null;
  awardedOn: IsoDate;
  awardedBy: Id<"user">;
  createdAt: Iso;
}

/** The special card as it rides on the card face. */
export interface SpecialCardBadge {
  kind: SpecialCardKind;
  label: string;
  title: string | null;
}

export function specialBadge(s: Pick<SpecialCard, "kind" | "title">): SpecialCardBadge {
  return { kind: s.kind, label: SPECIAL_CARD_LABEL[s.kind], title: s.title };
}

/** Field errors for a coach's special-card draft; empty = valid. */
export function validateSpecialCard(input: {
  kind: string;
  title: string | null;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!(SPECIAL_CARD_KINDS as readonly string[]).includes(input.kind)) {
    errors.kind = "Choose a special card";
    return errors;
  }
  const rule = SPECIAL_CARD_TITLE[input.kind as SpecialCardKind];
  const title = input.title?.trim() ?? "";
  if (rule.required && !title) errors.title = rule.prompt;
  if (title.length > 40) errors.title = "Keep it under 40 characters";
  return errors;
}

/** The latest special card per kind, newest first — what the athlete's card rail shows. */
export function latestSpecials<S extends Pick<SpecialCard, "kind" | "awardedOn">>(
  cards: readonly S[],
): S[] {
  const seen = new Set<SpecialCardKind>();
  return [...cards]
    .sort((a, b) => b.awardedOn.localeCompare(a.awardedOn))
    .filter((c) => (seen.has(c.kind) ? false : (seen.add(c.kind), true)));
}
