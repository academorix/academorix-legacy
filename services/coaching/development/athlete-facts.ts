/*
 * X15: people.athlete-updated messages can arrive out of order (at-least-once, retried). Each
 * carries the whole athlete fact set and the time it was true (`occurredAt`), so the newest wins
 * and an older message changes nothing — as iam's guardian links do (`onGuardianLinked`).
 */

/** True when a message dated `at` is older than the facts already stored (`storedAt`). */
export function isStaleAthleteFact(
  storedAt: Date | null | undefined,
  at: Date | undefined,
  /** A source version (people's `sourceUpdatedAt`): equal to the stored one is a redelivery. */
  versioned = false,
): boolean {
  if (!at || !storedAt) return false;
  return versioned ? at.getTime() <= storedAt.getTime() : at.getTime() < storedAt.getTime();
}
