import { matchIntents } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { competition, config, iam, scheduling, settings } from "~encore/clients";

import {
  matchEvents,
  type MatchEventsV1,
} from "../../../../../../competitions/competition/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { deliverIntent } from "../services/core.service";
import { guardiansOf } from "./subscriptions.listener";

/*
 * Match Day alerts (plan ai-full-scope §16) from `competition.match-events` (ids + kind only).
 * Who gets what is the pure `matchIntents` (domain match/notices.ts); this file gathers the
 * audience: the team's families from scheduling, their "Live match alerts" choice from settings,
 * the scorer's / injured child's guardians from our guardian links, the scorer's own login from
 * scheduling's self links, and medical staff covering the team from iam. Only the scorer's
 * guardians and the scorer themself get the named goal alert (owner decision, 28 Nov); everyone
 * else gets the kind-only one. Goal and full-time alerts need `match.goalPush`; injury notices
 * `match.live`.
 * Everything goes through `deliverIntent`, so quiet hours, digests and the matrix apply.
 */

export const LIVE_ALERTS_KEY = "notifications.match.liveAlerts";

const flagOn = async (tenantId: string, key: string) =>
  (
    await config.capabilityFlag(
      { key },
      { authData: authAs({ tenantID: tenantId, name: "Notifications" }) },
    )
  ).on;

/** The member's own "Live match alerts" choice for this academy (off when unreadable). */
export async function liveAlertsOn(tenantId: string, userId: string): Promise<boolean> {
  try {
    const set = await settings.effectiveInternal(
      { scope: "user" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Notifications" }) },
    );
    return set.entries.find((e) => e.key === LIVE_ALERTS_KEY)?.value === true;
  } catch {
    return false;
  }
}

/** Handler of `notifications-match-events` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onMatchEvents(m: MatchEventsV1): Promise<number> {
  if (m.version !== 1) return 0;
  if (m.kind !== "goal" && m.kind !== "full_time" && m.kind !== "injury_flag") return 0;
  const goalPushOn = m.kind === "injury_flag" ? false : await flagOn(m.tenantId, "match.goalPush");
  const liveOn = m.kind === "injury_flag" ? await flagOn(m.tenantId, "match.live") : false;
  if (!goalPushOn && !liveOn) return 0;
  const facts = await competition.matchFacts({
    tenantId: m.tenantId,
    fixtureId: m.fixtureId,
    firstNameOf: m.kind === "goal" && m.side === "ours" ? m.athleteId : null,
  });
  const ev = facts.events.find((e) => e.id === m.eventId);
  // Voided before we got here (or never ours): say nothing.
  if (!ev || ev.voidedAt) return 0;
  const sys = { authData: authAs({ tenantID: m.tenantId, name: "Notifications" }) };
  let optedIn: string[] = [];
  let scorerSelf: string[] = [];
  if (goalPushOn) {
    const { users, selves } = await scheduling.teamAudience({ teamId: facts.teamId }, sys);
    const families = users.filter((u) => u.relation === "guardian" || u.relation === "self");
    for (const u of families) if (await liveAlertsOn(m.tenantId, u.userId)) optedIn.push(u.userId);
    optedIn = [...new Set(optedIn)];
    // The scorer's own login (an athlete with an account): named like the scorer's guardians.
    if (m.kind === "goal" && m.side === "ours" && m.athleteId)
      scorerSelf = [
        ...new Set(selves.filter((s) => s.athleteId === m.athleteId).map((s) => s.userId)),
      ];
  }
  const kids = m.athleteId
    ? await guardiansOf(m.tenantId, [m.athleteId])
    : new Map<string, string[]>();
  const guardians = m.athleteId ? (kids.get(m.athleteId) ?? []) : [];
  let medicalStaff: string[] = [];
  if (liveOn && m.kind === "injury_flag")
    medicalStaff = (
      await iam.permissionHolders(
        { permission: "medical.profile.read", coversPath: facts.scopePath },
        sys,
      )
    ).holders.map((h) => h.userId);
  const intents = matchIntents({
    kind: m.kind,
    eventId: m.eventId,
    fixtureId: m.fixtureId,
    side: m.side,
    athleteId: m.athleteId,
    teamName: facts.teamName,
    ours: facts.state.ours,
    theirs: facts.state.theirs,
    minute: ev.minute,
    at: m.occurredAt,
    optedIn,
    scorerGuardians: m.kind === "goal" ? guardians : [],
    scorerSelf,
    scorerFirstName: facts.firstName,
    medicalStaff,
    childGuardians: m.kind === "injury_flag" ? guardians : [],
    goalPushOn,
    liveOn,
  });
  for (const intent of intents)
    try {
      await deliverIntent(m.tenantId, intent);
    } catch (e) {
      warn("match alert not delivered", { kind: intent.kind, error: String(e) });
    }
  return intents.length;
}

export const _matchEvents = new Subscription(matchEvents, "notifications-match-events", {
  handler: async (m) => {
    await onMatchEvents(m);
  },
});
