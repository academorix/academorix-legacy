/*
 * The register's reads while an academy is suspended (ACA-3482), the pure rule. Owner decision
 * 2026-11-14: a suspended academy keeps its children safe and nothing else works, so the safety
 * acts and the reads they need stay open (SAFETY_ALWAYS / SAFETY_READ in read-only.ts). The coach's
 * register also needs the session itself, the sessions to open it from (the coach's Today and the
 * registers still due) and the team's names, which live in scheduling, tenancy and people. Those
 * reads carry SAFETY_READ and, while the academy is suspended, answer only when this rule says so:
 *
 *   - The platform flag `safety.suspendedRegisterReads` is on (read from config's store; on in
 *     development and staging, OFF in production until the staging run). Off, unreadable or a
 *     catalogue default: the read is refused with `academy_suspended`, as before the change.
 *   - The session list (`GET /events`) answers only the register window: sessions overlapping
 *     the last 7 days (a register still due is one started in the last 7 days) up to the next
 *     day. The rest of the schedule stays closed.
 *   - One session (`GET /events/:id`) answers only when it overlaps that same window
 *     (`suspendedRegisterSessionOpen`, ACA-3967); any other session stays closed.
 *   - Only the register's reader: staff reach (the coach view). A family or athlete view gets
 *     nothing from these reads while suspended (`suspendedRegisterReader`, ACA-3967); a family's
 *     own child's safety reads live in the safety services (SAFETY_READ there), never here.
 *
 * Auth, permissions and RLS are unchanged: the tag only lifts the suspension. Encore-free, so plain
 * Vitest holds it; read-only.ts applies it (`admitSuspendedRegisterRead`).
 */

/** The platform flag behind the register's reads while suspended. */
export const SUSPENDED_REGISTER_READS_FLAG = "safety.suspendedRegisterReads";

const DAY_MS = 24 * 3_600_000;

/** How far back the session list reaches while suspended: a register is due for 7 days. */
export const SUSPENDED_REGISTER_BACK_MS = 7 * DAY_MS;

/** How far ahead the session list reaches while suspended: today and the next day. */
export const SUSPENDED_REGISTER_AHEAD_MS = DAY_MS;

/** config's answer for a platform flag (`config.platformCapabilityFlag`). */
export interface FlagAnswer {
  on: boolean;
  source?: string;
}

/**
 * Whether the flag lets a register read through while suspended: only an ON that config's store
 * answered. A catalogue default (`source: "defaults"`, config can't read its store) refuses.
 */
export function suspendedRegisterReadsOn(answer: FlagAnswer | null): boolean {
  return answer !== null && answer.source === "store" && answer.on === true;
}

/**
 * The part of a requested session range a suspended academy may read (epoch milliseconds), or
 * null when nothing of it falls inside the register window around `now`.
 */
export function suspendedRegisterRange(
  range: { from: number; to: number },
  now: number,
): { from: number; to: number } | null {
  const from = Math.max(range.from, now - SUSPENDED_REGISTER_BACK_MS);
  const to = Math.min(range.to, now + SUSPENDED_REGISTER_AHEAD_MS);
  return to > from ? { from, to } : null;
}

/**
 * Whether one session is inside the register window around `now` (epoch milliseconds): it
 * overlaps 7 days back to one day ahead, the same window `suspendedRegisterRange` keeps the list
 * to (ACA-3967). A session wholly before or after the window stays closed while suspended.
 */
export function suspendedRegisterSessionOpen(
  session: { startsAt: number; endsAt: number },
  now: number,
): boolean {
  if (Number.isNaN(session.startsAt) || Number.isNaN(session.endsAt)) return false;
  return (
    session.startsAt < now + SUSPENDED_REGISTER_AHEAD_MS &&
    session.endsAt > now - SUSPENDED_REGISTER_BACK_MS
  );
}

/**
 * Whether the caller may use the register's reads while the academy is suspended (ACA-3967): only
 * the register's reader, a caller answered with staff reach (the coach view). A family or athlete
 * view is refused (`academy_suspended`): the exemption is the coach's register, and a family's own
 * child's safety reads are the safety services' (their family safety view), not the schedule.
 */
export function suspendedRegisterReader(caller: { staff: boolean }): boolean {
  return caller.staff === true;
}
