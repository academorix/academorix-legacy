import { ageOn, errorCodeOf, guardianDecides } from "@academorix/domain";

/*
 * The demo families' own consent answers (ACA-2584, CTO ruling FIG-88: staff never record a
 * guardian's consent as theirs). The demo world's seeder is an academy owner, so it sends no
 * `consents` with `people.createAthlete` (people refuses any with
 * `people_consent_staff_cannot_record`, and then the athlete, its guardian links and every family
 * read built on them are missing). Each guardian gives their own answers instead, through the
 * family app's call (`people.setConsents` as that guardian), once their link is claimed (spec 052:
 * only an active link reads the child). R6: only while the guardian decides (under 18); from 18 the
 * athlete decides alone, so nothing is planned for an adult.
 */

/** A demo-world guardian link, as far as its consents go. */
export interface SeedConsentLink {
  /** The demo-world user key (`usr_sara`); `userIds` maps it to the real user id. */
  readonly userId: string;
  /** The guardian's answers as the demo world states them (photo, medical, transport). */
  readonly consents: Readonly<Record<string, boolean>>;
}

/** One guardian's own answers for one athlete: one `people.setConsents` call, as that guardian. */
export interface OwnConsentAnswer {
  /** The athlete's public id (`ath_…`), as `people.createAthlete` answered it. */
  readonly athleteId: string;
  /** The guardian's real user id: the call is made as them. */
  readonly userId: string;
  /** Every answer the demo world gives this guardian for this athlete. */
  readonly consents: Record<string, boolean>;
}

/**
 * The answers each linked guardian gives, themself, for an athlete the seed has just created. A
 * guardian with no account in this academy (`userIds` has no entry) or no answers gives none; an
 * athlete of 18 or more gets none (R6: a guardian's new decision is refused from 18).
 *
 * @param athleteId - The created athlete's public id.
 * @param dateOfBirth - The athlete's date of birth (`YYYY-MM-DD`), for the R6 age rule.
 * @param links - The athlete's demo-world guardian links.
 * @param userIds - Demo-world user key → real user id.
 * @param now - The day the age is taken on (today by default).
 * @returns One entry per guardian who answers, in the order of `links`.
 */
export function ownConsentAnswers(
  athleteId: string,
  dateOfBirth: string,
  links: readonly SeedConsentLink[],
  userIds: ReadonlyMap<string, string>,
  now: Date = new Date(),
): OwnConsentAnswer[] {
  if (!guardianDecides(ageOn(dateOfBirth, now))) return [];
  return links.flatMap((l) => {
    const userId = userIds.get(l.userId);
    const consents = { ...l.consents };
    return userId && Object.keys(consents).length > 0 ? [{ athleteId, userId, consents }] : [];
  });
}

/*
 * Safety learns of the athlete (athlete-registered) and of each guardian's claimed link
 * (guardian-linked, published when the family accepts the invite) by events. Until both are in,
 * `safety.recordOwnConsents` answers `safety_athlete_not_found` and records nothing, so people's
 * `setConsents` fails as a whole and stores no idempotent answer: the same call (same key) is made
 * again after a pause. The wait is bounded; any other answer, and a not-found past the last try,
 * is the seed's failure as before.
 */

/** Safety's answer while its copy of the athlete or of this guardian's link is not in yet. */
export const SAFETY_NOT_YET_CODE = "safety_athlete_not_found";

/** The bounds of a wait: how many calls in all, the first pause and the longest one (ms). */
export interface ConsentWait {
  readonly tries: number;
  readonly firstMs: number;
  readonly maxMs: number;
}

/** How long one guardian's answers wait for safety: 10 tries, 0.25 s doubling to 2 s apart. */
export const CONSENT_WAIT: ConsentWait = { tries: 10, firstMs: 250, maxMs: 2_000 };

/**
 * The pauses between the tries: one fewer than the tries, doubling from `firstMs` up to `maxMs`.
 * With `CONSENT_WAIT` that is 13.75 s in all, at most, per guardian and athlete.
 *
 * @param wait - The bounds (`CONSENT_WAIT` by default).
 * @returns The pause before each retry, in milliseconds.
 */
export function consentWaitPauses(wait: ConsentWait = CONSENT_WAIT): number[] {
  return Array.from({ length: Math.max(0, wait.tries - 1) }, (_, i) =>
    Math.min(wait.maxMs, wait.firstMs * 2 ** i),
  );
}

/**
 * Whether an error is safety's "not yet" (`safety_athlete_not_found`, read from the stable code in
 * the error's details, which Encore carries from safety through people to the seed).
 *
 * @param e - What the call threw.
 * @returns True only for that one stable code.
 */
export function safetyNotYet(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    "details" in e &&
    errorCodeOf(e.details) === SAFETY_NOT_YET_CODE
  );
}

const pauseFor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * `record` (one guardian's `people.setConsents`), made again while safety answers that it does not
 * know the athlete or the guardian yet, for a bounded time; the call is idempotent per key and a
 * refused one stored nothing.
 *
 * @param record - The call; made at most `pauses.length + 1` times.
 * @param pauses - The pauses between tries (`consentWaitPauses()` by default).
 * @param pause - How to wait (a real timer by default; tests pass their own).
 * @returns What `record` answered.
 * @throws Any other error at once; the last "not yet" once the tries are spent.
 */
export async function whenSafetyKnows<T>(
  record: () => Promise<T>,
  pauses: readonly number[] = consentWaitPauses(),
  pause: (ms: number) => Promise<void> = pauseFor,
): Promise<T> {
  for (const ms of pauses) {
    try {
      return await record();
    } catch (e) {
      if (!safetyNotYet(e)) throw e;
    }
    await pause(ms);
  }
  return record();
}
