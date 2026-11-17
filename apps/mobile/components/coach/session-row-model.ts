/**
 * The spoken label of a coach session row. Pure: it takes words already translated, so it is
 * unit-tested without the catalogue. The order is what a listener needs first: what kind of session,
 * its title, the team, the sport, when and where, then how it stands (cancelled, or the result).
 * A cancelled session says so and never carries a result; a session without a result says nothing
 * about one. Colour and the pill's score are never the only signal: the result is spoken in words.
 */
export interface SessionRowSpokenInput {
  kind: string;
  title: string;
  team: string;
  sport: string;
  when: string;
  venue: string;
  /** "Cancelled", when the session is cancelled. */
  cancelled?: string | null;
  /** The result in words ("Result: Win, 3 to 2"), when the session has one. */
  result?: string | null;
}

export function sessionRowSpoken(input: SessionRowSpokenInput): string {
  return [
    input.kind,
    input.title,
    input.team,
    input.sport,
    input.when,
    input.venue,
    input.cancelled ? input.cancelled : null,
    input.cancelled ? null : (input.result ?? null),
  ]
    .filter(Boolean)
    .join(", ");
}
