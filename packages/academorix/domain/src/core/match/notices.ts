import { notificationIntent, type NotificationIntent } from "../comms/notifications";

/*
 * Match Day notifications (plan ai-full-scope §16), pure: who gets what for one log event.
 * Privacy first:
 *
 *   goal        the team's families who turned on "Live match alerts": team name and score in the
 *               inbox, no child's name, the opponent never named; its push is kind-only words
 *               (notifications `text-copy.ts`), with no team, score or name;
 *   own child   our goal, to the scorer's own guardians and the scorer themself (their own login)
 *               only: the only alert with a child's name (owner decision, 28 Nov). Who is named is
 *               decided here per recipient: every other recipient (a team-mate's family, staff)
 *               gets the kind-only goal alert;
 *   full time   opted-in families, team name and score;
 *   injury      medical staff covering the team and the child's guardians, nobody else, no name
 *               and no detail on the lock screen (in-app + push, never email).
 *
 * Every intent names its channels (in-app + push), so quiet hours, the digest choice and the
 * member's matrix still apply through `shouldDeliver` (a deferred / digested alert is bundled
 * there); the dedupe key makes a redelivered event notify once.
 */

const LIVE = ["in_app", "push"] as const;

export interface MatchNoticeInput {
  kind: string;
  /** The log entry (`mle_…`), or null for full time confirmed. */
  eventId: string | null;
  fixtureId: string;
  side: "ours" | "theirs" | null;
  athleteId: string | null;
  teamName: string;
  ours: number;
  theirs: number;
  minute: number;
  at: string;
  /** The team's families (guardians and adult athletes) who turned on live match alerts. */
  optedIn: readonly string[];
  /** The scorer's own guardians (our goal with a scorer). */
  scorerGuardians: readonly string[];
  /** The scorer's own login, when the athlete has one (linked to the athlete as "self"). */
  scorerSelf: readonly string[];
  /** The scorer's first name (only for `scorerGuardians` and `scorerSelf`). */
  scorerFirstName: string | null;
  /** Injury flag: medical staff covering the team, and the child's guardians. */
  medicalStaff: readonly string[];
  childGuardians: readonly string[];
  /** Flags: `match.goalPush` (goal + full time) and `match.live` (injury distribution). */
  goalPushOn: boolean;
  liveOn: boolean;
}

export function matchIntents(i: MatchNoticeInput): NotificationIntent[] {
  const out: NotificationIntent[] = [];
  const score = `${i.teamName} ${i.ours}–${i.theirs}`;
  if (
    i.kind === "goal" &&
    i.goalPushOn &&
    i.eventId &&
    (i.side === "ours" || i.side === "theirs")
  ) {
    // The one named alert: the scorer's own guardians and the scorer themself, nobody else.
    const named = new Set(
      i.side === "ours" && i.athleteId && i.scorerFirstName
        ? [...i.scorerGuardians, ...i.scorerSelf]
        : [],
    );
    for (const userId of named)
      out.push(
        notificationIntent("schedule", "match_goal_own_child", {
          dedupeKey: `match:goal:${i.eventId}:${userId}`,
          recipientUserId: userId,
          athleteId: i.athleteId,
          title: `Goal! ${i.scorerFirstName} scored`,
          body: `${score} · ${i.minute}'`,
          createdAt: i.at,
          channels: [...LIVE],
          data: {
            fixtureId: i.fixtureId,
            athleteId: i.athleteId!,
            teamName: i.teamName,
            ours: i.ours,
            theirs: i.theirs,
            minute: i.minute,
          },
        }),
      );
    for (const userId of new Set(i.optedIn)) {
      if (named.has(userId)) continue;
      out.push(
        notificationIntent("schedule", "match_goal", {
          dedupeKey: `match:goal:${i.eventId}:${userId}`,
          recipientUserId: userId,
          title: i.side === "ours" ? `Goal! ${score}` : score,
          body: i.side === "ours" ? `${i.minute}'` : `The other team scored · ${i.minute}'`,
          createdAt: i.at,
          channels: [...LIVE],
          data: {
            fixtureId: i.fixtureId,
            teamName: i.teamName,
            side: i.side,
            ours: i.ours,
            theirs: i.theirs,
            minute: i.minute,
          },
        }),
      );
    }
  }
  if (i.kind === "full_time" && i.goalPushOn && i.eventId)
    for (const userId of new Set(i.optedIn))
      out.push(
        notificationIntent("schedule", "match_full_time", {
          dedupeKey: `match:ft:${i.fixtureId}:${userId}`,
          recipientUserId: userId,
          title: `Full time: ${score}`,
          body: "Open the match for the summary",
          createdAt: i.at,
          channels: [...LIVE],
          data: { fixtureId: i.fixtureId, teamName: i.teamName, ours: i.ours, theirs: i.theirs },
        }),
      );
  if (i.kind === "injury_flag" && i.liveOn && i.eventId && i.athleteId) {
    const guardians = new Set(i.childGuardians);
    const seen = new Set<string>();
    for (const [userId, audience] of [
      ...[...guardians].map((u) => [u, "guardian"] as const),
      ...i.medicalStaff.map((u) => [u, "medical"] as const),
    ]) {
      if (seen.has(userId)) continue;
      seen.add(userId);
      out.push(
        notificationIntent("progress", "match_injury_flag", {
          dedupeKey: `match:injury:${i.eventId}:${userId}`,
          recipientUserId: userId,
          athleteId: audience === "guardian" ? i.athleteId : null,
          title: `Possible injury in ${i.teamName}'s match`,
          body: "Open the match to follow up",
          createdAt: i.at,
          channels: [...LIVE],
          data: { fixtureId: i.fixtureId, athleteId: i.athleteId, audience },
        }),
      );
    }
  }
  return out;
}

/** The "report ready" push for a family member: no child's name, ever. */
export function matchReportReadyIntent(i: {
  recipientUserId: string;
  fixtureId: string;
  reportId: string;
  athleteId: string | null;
  teamName: string;
  at: string;
}): NotificationIntent {
  return notificationIntent("progress", "match_report_ready", {
    dedupeKey: `match:report:${i.reportId}:${i.recipientUserId}`,
    recipientUserId: i.recipientUserId,
    athleteId: i.athleteId,
    title: "Match report ready",
    body: `The coach shared the report from ${i.teamName}'s match`,
    createdAt: i.at,
    channels: [...LIVE],
    data: { fixtureId: i.fixtureId, reportId: i.reportId },
  });
}
