import { ageOn, guardianDecides } from "@academorix/domain";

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
