/**
 * Messaging safeguards: no private 1:1 channel between a member of staff and a
 * minor — a guardian of every minor in the thread is always copied — and staff
 * can't delete messages. Messages are retained for a fixed period.
 */
import { ADULT_AGE } from "../athletes";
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
 * guardian on record can't be messaged by staff at all, and a minor is never in a
 * thread with another athlete (ACA-510).
 */
export function checkMessageThread(participants: readonly ThreadParticipant[]): ThreadCheck {
  const hasStaff = participants.some((p) => p.kind === "staff");
  const minors = participants.filter((p) => p.kind === "athlete" && (p.age ?? 0) < ADULT_AGE);
  // ACA-510 (owner decision 2026-10-25): no athlete ↔ athlete messaging when a minor is involved,
  // even with staff in the thread.
  if (minors.length && participants.filter((p) => p.kind === "athlete").length > 1)
    return {
      ok: false,
      addGuardians: [],
      reason: "Athletes under 18 can't be in a conversation with other athletes",
    };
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
