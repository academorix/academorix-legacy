import { notificationIntent, type NotificationIntent } from "../comms/notifications";
import type { StoryTrigger } from "./triggers";

/*
 * Auto stories (plan ai-full-scope §17): who hears that a story went up. Only the moments that matter:
 *
 *   full time   the team's families, the team name only: no child is named;
 *   milestone   the child's own guardians (and the athlete's own login), with the child's first
 *               name only when the story itself names them (photo consent);
 *   everything else   nobody (the story is in the community feed).
 *
 * One notice per person per match (the dedupe key is the fixture's), so several stories from one
 * match bundle into one; quiet hours and the digest choice apply in notifications (`shouldDeliver`:
 * a story notice is never urgent).
 */

const LIVE = ["in_app", "push"] as const;

export interface StoryPostedInput {
  draftId: string;
  trigger: StoryTrigger;
  fixtureId: string | null;
  teamName: string;
  at: string;
  /** Milestone: the child, their first name if the story names them, and their own people. */
  child: {
    athleteId: string;
    firstName: string | null;
    recipientUserIds: readonly string[];
  } | null;
  /** Full time: the team's families (guardians and adult athletes). */
  teamFamilies: readonly string[];
}

export function storyPostedIntents(i: StoryPostedInput): NotificationIntent[] {
  const out: NotificationIntent[] = [];
  const key = (userId: string) =>
    i.fixtureId ? `story:fixture:${i.fixtureId}:${userId}` : `story:${i.draftId}:${userId}`;
  if (i.trigger === "milestone" && i.child) {
    const c = i.child;
    for (const userId of new Set(c.recipientUserIds))
      out.push(
        notificationIntent("progress", "story_posted", {
          dedupeKey: key(userId),
          recipientUserId: userId,
          athleteId: c.athleteId,
          title: c.firstName ? `A story for ${c.firstName}` : "A new milestone story",
          body: `${i.teamName} shared a milestone story`,
          createdAt: i.at,
          channels: [...LIVE],
          data: { draftId: i.draftId, fixtureId: i.fixtureId, athleteId: c.athleteId },
        }),
      );
  }
  if (i.trigger === "full_time")
    for (const userId of new Set(i.teamFamilies))
      out.push(
        notificationIntent("progress", "story_posted", {
          dedupeKey: key(userId),
          recipientUserId: userId,
          title: `${i.teamName}: the full-time story is up`,
          body: "Open the app to see it",
          createdAt: i.at,
          channels: [...LIVE],
          data: { draftId: i.draftId, fixtureId: i.fixtureId, athleteId: null },
        }),
      );
  return out;
}
