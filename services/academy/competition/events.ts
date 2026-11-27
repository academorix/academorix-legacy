import { Topic } from "encore.dev/pubsub";

/*
 * `competition.fixture-changed` v1 — a fixture involving one of our teams was scheduled,
 * moved, given a result or cancelled. Scheduling (agent-be-ops) subscribes and keeps the
 * team's `match` event in step (keyed on `fixtureId`), then calls
 * `competition.linkFixtureEvent` with the event id. Notifications may tell families.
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
  occurredAt: string;
}

export const fixtureChanged = new Topic<FixtureChangedV1>("fixture-changed", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `competition.match-events` v1 — Match Day (plan ai-full-scope §16): an event of a fixture's
 * live log was recorded or voided, or full time was confirmed. Ids and the kind only: no name,
 * no note, no score (subscribers read what they may through competition's endpoints, which
 * apply the read rules). Published only while `match.eventLog` is on for the academy.
 *
 *   notifications  goal / full-time pushes (match.goalPush), injury flags to medical staff + guardians
 *   development    appearances, minutes, goals, assists, clean sheets, milestones (match.realtimeProfiles)
 */
export interface MatchEventsV1 {
  version: 1;
  /** `${kind}:${eventId or fixtureId}`: redelivery-safe. */
  dedupeKey: string;
  tenantId: string;
  fixtureId: string;
  teamId: string;
  /** The team's scope path (live fan-out, recipients' coverage). */
  scopePath: string;
  /** The log entry (`mle_…`); null for `full_time_confirmed`. */
  eventId: string | null;
  kind:
    | "kickoff"
    | "goal"
    | "shot"
    | "substitution"
    | "card"
    | "injury_flag"
    | "period_end"
    | "full_time"
    | "note"
    | "voided"
    | "full_time_confirmed";
  /** goal: ours | theirs; otherwise null. */
  side: "ours" | "theirs" | null;
  /** goal / card / injury flag: our athlete (`ath_…`), else null. */
  athleteId: string | null;
  occurredAt: string;
}

export const matchEvents = new Topic<MatchEventsV1>("match-events", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `competition.team-site-changed` v1 — a team's website switches changed (site-results.ts:
 * "Show this team's results on the website", "Hide scores on the website"). Ids only: no name,
 * no score. Marketing drops the academy's cached live data when its published site shows that
 * team, so the change shows within a minute ("Changes show within a minute", EditorResults).
 */
export interface TeamSiteChangedV1 {
  version: 1;
  /** `team-site:<teamId>:<idempotency key>`: redelivery-safe. */
  dedupeKey: string;
  tenantId: string;
  teamId: string;
  occurredAt: string;
}

export const teamSiteChanged = new Topic<TeamSiteChangedV1>("team-site-changed", {
  deliveryGuarantee: "at-least-once",
});
