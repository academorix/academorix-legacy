import { staffIntents, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * New player-card suggestions are waiting for a coach (notification gap NL10). Pure, so the rules
 * are tested on their own; the endpoints and the wearable subscription hand the intents over
 * after the suggestions were written (best effort).
 *
 * Who hears it: the staff who may approve suggestions into the card — the team's coaches (they
 * hold `development.pb.approve` on their own teams), or for a team with no coach the staff holding
 * it over the team — minus the person whose action raised them
 * (a coach recording test results sees the suggestions on screen). Coaches and console staff
 * only: a family never sees a draft (the PII row "PlayerCard suggestions"), and no guardian holds
 * that permission.
 * How often: one notice per team per batch (a gala or a test session can raise dozens), keyed on
 * the batch's first suggestion so a retried batch notifies once. In-app only.
 * What it says: the kind-only staff copy, the suggestion id, the athlete id when the batch is about
 * one athlete, and how many. Never an attribute, a value, a basis or a child's name.
 */

export interface NewSuggestion {
  id: string;
  athleteId: string;
  teamId: string;
}

export function suggestionNotices(input: {
  suggestions: readonly NewSuggestion[];
  reviewersByTeam: ReadonlyMap<string, readonly string[]>;
  actorUserId: string | null;
  at: Iso;
}): NotificationIntent[] {
  const byTeam = new Map<string, NewSuggestion[]>();
  for (const s of input.suggestions) byTeam.set(s.teamId, [...(byTeam.get(s.teamId) ?? []), s]);
  return [...byTeam].flatMap(([teamId, list]) => {
    const first = [...list].sort((a, b) => a.id.localeCompare(b.id))[0]!;
    const athletes = new Set(list.map((s) => s.athleteId));
    return staffIntents({
      kind: "card_suggestion_proposed",
      recordId: first.id,
      data: {
        suggestionId: first.id,
        athleteId: athletes.size === 1 ? first.athleteId : "",
        count: list.length,
      },
      recipientUserIds: [...new Set(input.reviewersByTeam.get(teamId) ?? [])].filter(
        (u) => !!u && u !== input.actorUserId,
      ),
      at: input.at,
    });
  });
}
