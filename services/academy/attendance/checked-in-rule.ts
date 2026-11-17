/*
 * Who is "in" at a session, the pure part (Venue in 3D, L1: "13 of 14 in"). A mark of `present` or `late` counts; an
 * absent or excused one does not (the same rule as `chargeable` in outcomes.ts). Counts per session only: no athlete,
 * name or id leaves this file. No Encore.
 */

const IN = new Set(["present", "late"]);

/** Pure: per event id, how many athletes are marked in. An event with no mark in is absent from the answer. */
export function checkedInCounts(
  marks: readonly { eventId: string; athleteId: string; status: string }[],
): Record<string, number> {
  const seen = new Set<string>();
  const out: Record<string, number> = {};
  for (const m of marks) {
    if (!IN.has(m.status)) continue;
    const once = `${m.eventId}\u0000${m.athleteId}`; // one athlete counts once per session
    if (seen.has(once)) continue;
    seen.add(once);
    out[m.eventId] = (out[m.eventId] ?? 0) + 1;
  }
  return out;
}
