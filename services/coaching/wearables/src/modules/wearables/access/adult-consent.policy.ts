// Academorix file contract:
// Purpose: Decides whose "Share Footbar data" consent is taken for an athlete under the from-18 rule (R6, ACA-2584): a guardian's or staff's only for a child, the athlete's own from 18, fail closed.
// Boundary: what adult-consent.policy declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { warn } from "encore.dev/log";

import { people } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { ADULT_DECIDES_CONSENT } from "../../../../../../lib/adult-consent";
import { coded } from "../../../../../../lib/errors";
import { isTest } from "../services/footbar-config.service";
import {
  allowedForAthlete,
  relationsOrThrow,
  requireForAthlete,
  type AthleteAccess,
} from "./athlete-access.policy";

/*
 * The from-18 rule for the "Share Footbar data with <academy>" consent (R6, ACA-2584; main hotfix
 * h3, staff folded in by h4). The athlete's age is read from people at connect time (`consentDecider`: two booleans, the
 * birth date never leaves people), on UTC calendar days, the rule safety's Consent Centre and
 * people's guardian links use (`services/lib/adult-consent.ts`):
 *
 *   a guardian           (the `own-children` grant of `wearables.connect`) records it only while
 *                        the athlete is under 18 by a readable birth date. From the 18th birthday,
 *                        or with no readable birth date, refused: `wearables_adult_decides_consent`
 *                        ("This is now the athlete's own decision."). No consent row is written.
 *   the athlete          from their own login, records it ONLY from 18 by a readable birth date
 *                        (their own decision). Under 18 refused (`wearables_missing_permission`:
 *                        only a guardian decides), even when the athlete also holds
 *                        `wearables.connect` through a staff grant (h5); no readable birth date:
 *                        `wearables_consent_age_unreadable`. No consent row is written.
 *   staff                holding `wearables.connect` unconditionally (owner, admin, a branch grant):
 *                        the same as a guardian (CTO ruling, h4): only for a child by a readable
 *                        birth date; for an athlete aged 18 or over, or with no readable birth
 *                        date, refused with the same words and no row. The adult records it.
 *   age unreadable       people does not answer: refused with `wearables_consent_age_unreadable`
 *                        (fails closed; never falls back to the permission alone).
 *
 * Who the caller is comes from people's `relationships` feed (only to tell the athlete themself
 * apart; read strictly, so people not answering refuses instead of reading the athlete as staff),
 * the age from `consentDecider`; neither is ever taken from the request. Hotfix #6: `consentDecider`
 * also says whether the caller is the athlete's own login from the stored login itself (an archived
 * athlete's, or one under 13, that `relationships` no longer shows): such a login holding
 * `own-children` or a staff grant is still the athlete, so it records the consent only as the
 * athlete, from 18 (under 18 `wearables_missing_permission`, no readable birth date
 * `wearables_consent_age_unreadable`).
 */

/** Words for a refusal because people did not answer (a transient failure, not a decision). */
const AGE_UNREADABLE =
  "We couldn't check who decides this consent just now. Try again in a moment.";

/** People's answer for one athlete and the caller (`consentDecider`). */
interface DeciderAnswer {
  guardianDecides: boolean;
  selfDecides: boolean;
  /**
   * Hotfix #6: the caller is the athlete's own login, read by people from the stored login (any
   * status, any age). Always sent by people; a test answer that leaves it out means "no".
   */
  ownLogin?: boolean;
}

type Decider = (athleteId: string, a: AuthData) => Promise<DeciderAnswer>;

const fromPeople: Decider = (athleteId) => people.consentDecider({ athleteId });
let deciderOverride: Decider | null = null;

/** Tests only: answer who decides without calling people (a throwing answer = people unreachable). */
export function setConsentDeciderForTests(f: Decider | null) {
  if (!isTest()) throw new Error("setConsentDeciderForTests is for tests only");
  deciderOverride = f;
}

/** Who decides for this athlete today, or a refusal when people can't say (fails closed). */
async function decider(athleteId: string, a: AuthData): Promise<DeciderAnswer> {
  try {
    return await (deciderOverride ?? fromPeople)(athleteId, a);
  } catch (e) {
    warn("footbar consent from 18: age unreadable; the consent is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    throw coded.failedPrecondition("wearables_consent_age_unreadable", AGE_UNREADABLE);
  }
}

/**
 * The caller's relationships, read strictly (h5): when people does not answer, the caller can't be
 * told apart from the athlete themself, so the consent is refused rather than read as staff's.
 */
async function callerRelations(a: AuthData) {
  try {
    return await relationsOrThrow(a);
  } catch (e) {
    warn("footbar consent: relationships unreadable; the consent is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    throw coded.failedPrecondition("wearables_consent_age_unreadable", AGE_UNREADABLE);
  }
}

/**
 * Refuses a caller whose "Share Footbar data" consent may not be taken for this athlete now; run
 * before the consent row is written. Assumes nothing about the caller's reach: an outsider still
 * gets not_found, a coach still `wearables_missing_permission`.
 *
 * @throws `wearables_athlete_not_found` (not_found); `wearables_missing_permission` /
 *   `wearables_adult_decides_consent` (permission_denied); `wearables_consent_age_unreadable`
 *   (failed_precondition) when people does not answer, or for the athlete's own login with no
 *   readable birth date.
 */
export async function requireFootbarConsentDecider(
  a: AuthData,
  access: AthleteAccess,
): Promise<void> {
  const rel = await callerRelations(a);
  // The athlete themself, from their own login: their own decision from 18, and only then (h5). A
  // staff grant (`wearables.connect` held unconditionally, e.g. a 17-year-old assistant coach)
  // never stands in for it: under 18 only a guardian decides.
  if (rel.athleteId && rel.athleteId === access.athleteId) {
    if (!(await allowedForAthlete(a, "wearables.view", access)))
      throw coded.notFound("wearables_athlete_not_found", "athlete not found");
    return requireOwnDecision(await decider(access.athleteId, a));
  }
  await requireForAthlete(a, "wearables.connect", access);
  const who = await decider(access.athleteId, a);
  // Hotfix #6: the athlete's own login that `relationships` no longer reads as the athlete (an
  // archived athlete, or one under 13) is still theirs, as people says from the stored login. It
  // never records the consent as a guardian or as staff: only as the athlete, from 18.
  if (who.ownLogin === true) return requireOwnDecision(who);
  // Anyone else recording it (a guardian through `own-children`, or staff holding the permission
  // unconditionally) does so only for a child by a readable birth date (h4: staff folded in).
  if (!who.guardianDecides)
    throw coded.permissionDenied("wearables_adult_decides_consent", ADULT_DECIDES_CONSENT);
}

/** The athlete's own decision: taken from 18 by a readable birth date, and only then (h5). */
function requireOwnDecision(own: DeciderAnswer): void {
  if (own.selfDecides) return;
  if (own.guardianDecides)
    throw coded.permissionDenied(
      "wearables_missing_permission",
      "only a guardian records this consent for an athlete under 18",
    );
  // No readable birth date: nobody's decision is taken (fails closed).
  throw coded.failedPrecondition("wearables_consent_age_unreadable", AGE_UNREADABLE);
}
