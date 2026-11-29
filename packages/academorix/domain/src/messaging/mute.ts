import type { NotificationIntent } from "../comms/notifications";

/*
 * Per-thread mute (G.8). A mute only silences push / email / SMS for that member: the thread
 * still shows the message and its unread count, and the live stream still updates it. The
 * guardian copy on a staff ↔ minor thread (`addedBy: "system"`) can never be muted — that
 * copy is the safeguarding control.
 */

export const MUTE_CHOICES = ["8h", "1w", "forever", "off"] as const;
export type MuteChoice = (typeof MUTE_CHOICES)[number];

/** "Forever" is stored as a far-future instant so one nullable column covers every choice. */
export const MUTED_FOREVER = "9999-12-31T23:59:59.000Z";

/** When a mute chosen at `now` ends; null = not muted. */
export function muteUntil(choice: MuteChoice, now: Date): Date | null {
  if (choice === "off") return null;
  if (choice === "forever") return new Date(MUTED_FOREVER);
  return new Date(now.getTime() + (choice === "8h" ? 8 : 24 * 7) * 3_600_000);
}

export interface MutableMember {
  userId: string;
  addedBy: string;
  mutedUntil?: Date | string | null;
}

/** Why this member can't mute the thread, or null. */
export function checkCanMute(m: Pick<MutableMember, "addedBy">): string | null {
  return m.addedBy === "system"
    ? "A guardian copied on a conversation with a child under 18 always gets its notifications"
    : null;
}

export function isMuted(m: MutableMember, now: Date): boolean {
  if (!m.mutedUntil || checkCanMute(m)) return false;
  return new Date(m.mutedUntil).getTime() > now.getTime();
}

/** Drop the notification intents of members who muted the thread. */
export function unmutedIntents<I extends Pick<NotificationIntent, "recipientUserId">>(
  intents: readonly I[],
  members: readonly MutableMember[],
  now: Date,
): I[] {
  const muted = new Set(members.filter((m) => isMuted(m, now)).map((m) => m.userId));
  return intents.filter((i) => !muted.has(i.recipientUserId));
}
