import { Topic } from "encore.dev/pubsub";

/*
 * `competition.fixture-changed` v1 — a fixture involving one of our teams was scheduled,
 * moved, given a result or cancelled. Scheduling (agent-be-ops) subscribes and keeps the
 * team's `match` event in step (keyed on `fixtureId`), then calls
 * `competition.linkFixtureEvent` with the event id. Notifications tells families the result
 * (`recipientUserIds`, resolved here from the squad).
 * Byes and pairings between two other clubs are never published.
 */
export interface FixtureChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "scheduled" | "moved" | "result" | "cancelled";
  fixtureId: string;
  competitionId: string;
  competitionName: string;
  teamId: string;
  scopePath: string;
  /** Scheduling's event, when already linked. */
  eventId: string | null;
  /** "vs Al Wasl Juniors · Dubai Junior League U10", "Gala: Dubai Junior Gala Series". */
  title: string;
  opponent: string | null;
  homeAway: "home" | "away" | null;
  startsAt: string;
  endsAt: string;
  venue: string;
  status: "scheduled" | "cancelled" | "completed";
  /** From our side, once played. */
  result: { ours: number; theirs: number; outcome: string } | null;
  /**
   * Guardians of the team's active squad (`usr_…`), present on `result` only — the people a
   * result notification may reach. Ids only; absent on earlier messages.
   */
  recipientUserIds?: string[];
  occurredAt: string;
}

export const fixtureChanged = new Topic<FixtureChangedV1>("fixture-changed", {
  deliveryGuarantee: "at-least-once",
});
