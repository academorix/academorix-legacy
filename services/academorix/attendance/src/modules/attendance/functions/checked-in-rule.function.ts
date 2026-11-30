// Academorix file contract:
// Purpose: checked in rule function, part of the attendance module.
// Boundary: what checked-in-rule.function declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/*
 * Who is "in" at a session, the pure part (Venue in 3D, L1: "13 of 14 in"). A mark counts only when someone observed
 * it (`observedAt` set: a coach's tap, a gate tap, a correction, a queued mark): the register is pre-filled for the
 * whole roster on its first save (`attendance.defaultStatus` "present", or an RSVP), and a pre-filled "present" is a
 * guess, not an arrival, so counting it would read "N of N in" while children are still on their way. Of the observed
 * marks, `present` and `late` are in; absent and excused are not (the same rule as `chargeable` in outcomes.ts).
 *
 * A session with no observed mark at all is left OUT of the answer: that is "unknown", never zero. A session with
 * observed marks is in the answer, and its number can be a true 0. Counts per session only: no athlete, name or id
 * leaves this file. No Encore.
 */

const IN = new Set(["present", "late"]);

/**
 * Pure: per event id, how many athletes are observed in. Only an event with at least one observed mark is in the
 * answer; any other event is absent (unknown).
 */
export function checkedInCounts(
  marks: readonly {
    eventId: string;
    athleteId: string;
    status: string;
    observedAt: Date | null;
  }[],
): Record<string, number> {
  const seen = new Set<string>();
  const out: Record<string, number> = {};
  for (const m of marks) {
    if (!m.observedAt) continue; // pre-filled, never observed: says nothing about who has arrived
    const once = `${m.eventId}\u0000${m.athleteId}`; // one athlete counts once per session
    if (seen.has(once)) continue;
    seen.add(once);
    out[m.eventId] ??= 0;
    if (IN.has(m.status)) out[m.eventId] = (out[m.eventId] ?? 0) + 1;
  }
  return out;
}
