/**
 * Messaging safeguards: no private 1:1 channel between a member of staff and a
 * minor — a guardian of every minor in the thread is always copied — and staff
 * can't delete messages. Messages are retained for a fixed period.
 */
import { ADULT_AGE } from "../people/athletes";
import type { Iso } from "../ids";

export type ParticipantKind = "staff" | "guardian" | "athlete";

export interface ThreadParticipant {
  userId: string;
  kind: ParticipantKind;
  /** For athletes: their age today. */
  age?: number;
  /** For athletes: their guardians' user ids, in contact order. */
  guardianUserIds?: readonly string[];
}

export interface ThreadCheck {
  ok: boolean;
  /** Guardians the system adds so no minor is alone with staff. */
  addGuardians: string[];
  reason: string | null;
}

/**
 * Checks a new thread. Staff + minor ⇒ at least one guardian of each minor is
 * copied (the first in contact order is added when none is). A minor with no
 * guardian on record can't be messaged by staff at all.
 */
export function checkMessageThread(participants: readonly ThreadParticipant[]): ThreadCheck {
  const hasStaff = participants.some((p) => p.kind === "staff");
  const minors = participants.filter((p) => p.kind === "athlete" && (p.age ?? 0) < ADULT_AGE);
  if (!hasStaff || minors.length === 0) return { ok: true, addGuardians: [], reason: null };
  const present = new Set(participants.map((p) => p.userId));
  const add: string[] = [];
  for (const m of minors) {
    const gs = m.guardianUserIds ?? [];
    if (gs.length === 0)
      return {
        ok: false,
        addGuardians: [],
        reason: "This athlete has no guardian on record — staff can't message them directly",
      };
    if (!gs.some((g) => present.has(g) || add.includes(g))) add.push(gs[0]!);
  }
  return {
    ok: true,
    addGuardians: add,
    reason: add.length
      ? "A guardian is always copied when staff message an athlete under 18"
      : null,
  };
}

/** An athlete under 18 with no guardian on record: staff can't message them at all (ACA-3649). */
export function hasNoGuardianOnRecord(p: ThreadParticipant): boolean {
  return p.kind === "athlete" && (p.age ?? 0) < ADULT_AGE && (p.guardianUserIds ?? []).length === 0;
}

/**
 * Why `viewer` can't start a conversation with `contact` because of the guardian copy, or null
 * (ACA-3649). It is `checkMessageThread` on the pair, so a contact list never offers someone the
 * server then refuses when the thread is started. Only the guardian-copy rule: whether families
 * may message each other is the thread planner's (`planDirectThread`).
 */
export function guardianCopyBlock(
  viewer: ThreadParticipant,
  contact: ThreadParticipant,
): string | null {
  const check = checkMessageThread([viewer, contact]);
  return check.ok ? null : check.reason;
}

/** Staff can never delete; a guardian or athlete may hide a message from their own view only. */
export function canDeleteMessage(actor: ParticipantKind): boolean {
  return actor !== "staff";
}

export interface RetentionPolicy {
  /** Years messages involving a minor are kept (safeguarding evidence). */
  minorThreadYears: number;
  adultThreadYears: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = { minorThreadYears: 7, adultThreadYears: 2 };

export function retainUntil(
  sentAt: Iso,
  involvesMinor: boolean,
  policy: RetentionPolicy = DEFAULT_RETENTION,
): Iso {
  const d = new Date(sentAt);
  d.setUTCFullYear(
    d.getUTCFullYear() + (involvesMinor ? policy.minorThreadYears : policy.adultThreadYears),
  );
  return d.toISOString();
}

/**
 * How long a record that may concern a child is kept, counted from `from` (a message's sent time,
 * an approved match report's approval time): the same 7 / 2 years as messages, one definition.
 */
export function recordRetainUntil(from: Iso, concernsMinor: boolean): Iso {
  return retainUntil(from, concernsMinor);
}
