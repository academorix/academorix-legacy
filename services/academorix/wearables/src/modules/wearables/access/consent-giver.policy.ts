// Academorix file contract:
// Purpose: Decides who may record (and withdraw) the Footbar data-sharing consent for an athlete under the from-18 rule: with the flag on (ACA-2674) the athlete themself from 18, a guardian under 18, never staff; flag on or off (main hotfix #4, R6) nobody but the athlete from 18, and nobody while the age can't be read.
// Boundary: what consent-giver.policy declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  footbarConsentGiverOf,
  footbarConsentGiverRefusal,
  type ErrorCode,
  type FootbarConsentGiver,
  type FootbarConsentGiverRefusal,
} from "@academorix/domain";
import { warn } from "encore.dev/log";
import { config, people } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import type { Relations } from "#lib/relations";
import {
  allowedForAthlete,
  relationsOf,
  relationsOrThrow,
  requireForAthlete,
  type AthleteAccess,
} from "./athlete-access.policy";

/*
 * The from-18 rule for the "Share Footbar data with <academy>" consent (ACA-2674, found in the
 * ACA-2584 r7 verify), behind the platform flag `wearables.footbarConsentFromEighteen` (OFF in
 * production until its staging run):
 *
 *   athlete 18 or over   only the athlete, from their own login, records it; a guardian or a staff
 *                        member is refused with `wearables_adult_athlete_decides`. The athlete role
 *                        holds no `wearables.connect`: the own login is what lets them connect.
 *   athlete under 18     only a guardian of the athlete who holds `wearables.connect` records it;
 *                        the child themself or a staff member is refused with
 *                        `wearables_guardian_decides`.
 *   age unreadable       people unreachable, an athlete people does not know, or no readable date
 *                        of birth: refused with `wearables_consent_giver_unknown` (fails closed;
 *                        never falls back to "whoever holds wearables.connect"; main hotfix #4).
 *
 * Disconnecting (which withdraws the consent) stays with whoever holds `wearables.connect` (the
 * academy may always stop processing) plus, with the flag on, the adult athlete themself; a
 * guardian of an adult athlete no longer withdraws it for them.
 *
 * Who the caller is comes from people's `relationships` feed (`footbarConsentGiverOf`); the age
 * from people's `consentDecider` (two booleans on UTC calendar days, the shared rule in
 * services/platform/service-kit/adult-consent.ts). Neither is ever taken from the request.
 *
 * Flag off: the production rule of main hotfix #4 (R6, ACA-2584; twins of main 2a494e4a73,
 * 476fdba620 and 66d5600053), which development must keep whatever the flag says:
 *
 *   the athlete          from their own login, records it ONLY from 18 by a readable birth date
 *                        (their own decision; they need `wearables.view`, not `wearables.connect`).
 *                        Under 18 refused (`wearables_guardian_decides`: only a guardian decides),
 *                        even when the login also holds `wearables.connect` through a staff grant.
 *   a guardian, staff    holding `wearables.connect` (a guardian through `own-children`, staff
 *                        unconditionally) record it only while the athlete is under 18 by a
 *                        readable birth date; from the 18th birthday refused with
 *                        `wearables_adult_athlete_decides`. No consent row is written.
 *   age unreadable       no readable birth date, people not answering about the age, or the
 *                        caller's relationships unreadable (the athlete can't be told apart from
 *                        staff): refused with `wearables_consent_age_unreadable` (fails closed).
 *
 * Hotfix #6 (ACA-2584), flag on or off: the athlete's own login that `relationships` no longer
 * reads as the athlete (one who has left, or under 13) is still theirs, as people says from the
 * stored login (`consentDecider.ownLogin`). Linked as their guardian, or holding
 * `wearables.connect` through a staff grant, it never records the consent as a guardian or as
 * staff: only as the athlete, from 18 (under 18 `wearables_guardian_decides`). People not
 * answering refuses (`wearables_consent_giver_unknown`: fails closed).
 */

/** The platform capability flag (global only; `packages/academorix/api/src/core/flags.ts`). */
export const FOOTBAR_CONSENT_FROM_EIGHTEEN_FLAG = "wearables.footbarConsentFromEighteen";

/** The words shown when the athlete's age can't be read right now. */
const GIVER_UNKNOWN_MESSAGE =
  "We couldn't check who gives this consent right now. Try again in a moment";

/**
 * The words for `wearables_consent_age_unreadable` (main hotfix #4): the English catalogue's
 * (`error.code.wearables_consent_age_unreadable` in packages/figentra/i18n/assets/lang/en.json).
 */
const AGE_UNREADABLE_MESSAGE =
  "We couldn't check who decides this consent just now. Try again in a moment.";

/**
 * Where the flag and the age are read. A test switches either in its own process by replacing the
 * function (as `incidentKindGate` in safety); handlers never do.
 */
export const consentGiverReads: {
  /** True only for an answer from the flag store that says on; unreadable reads as off. */
  flag: () => Promise<boolean>;
  /**
   * Whether the athlete is 18 or over today (server date of birth): true from the 18th birthday,
   * false under 18, null when nobody decides (an athlete people does not know here, or no readable
   * date of birth: fails closed, main hotfix #4); throws when people does not answer.
   */
  adult: (athleteId: string) => Promise<boolean | null>;
  /**
   * Hotfix #6: whether the caller is the athlete's own login, from people's stored login (any
   * status, any age); throws when unreadable. The caller is the propagated AuthData (`a` only
   * lets a test answer per caller).
   */
  ownLogin: (athleteId: string, a: AuthData) => Promise<boolean>;
} = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({
        key: FOOTBAR_CONSENT_FROM_EIGHTEEN_FLAG,
      });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("footbar consent from 18: flag unreadable; the previous rule applies", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
  adult: async (athleteId) => {
    // Main hotfix #4 (R6): people's own answer on UTC calendar days, two booleans, never the birth
    // date. Neither (unknown here, or no readable date of birth): nobody decides.
    const r = await people.consentDecider({ athleteId });
    if (r.selfDecides) return true;
    if (r.guardianDecides) return false;
    return null;
  },
  ownLogin: async (athleteId) => (await people.consentDecider({ athleteId })).ownLogin === true,
};

/**
 * Hotfix #6: the caller as people knows them for this athlete. A caller `relationships` already
 * reads as the athlete stays the athlete; anyone else is the athlete too when people says the
 * caller is the athlete's own login (from the stored login, any status, any age). Null when
 * people can't say (the caller then records nothing: fails closed).
 */
async function ownLoginGiver(
  a: AuthData,
  athleteId: string,
  giver: FootbarConsentGiver,
): Promise<FootbarConsentGiver | null> {
  if (giver === "athlete") return giver;
  try {
    return (await consentGiverReads.ownLogin(athleteId, a)) ? "athlete" : giver;
  } catch (e) {
    warn("footbar consent: people did not say whether the caller is the athlete's own login", {
      error: e instanceof Error ? e.name : "error",
    });
    return null;
  }
}

/**
 * The athlete's age for the rule: true 18 or over, false under 18, null when it can't be read
 * (people not answering, an athlete people does not know, or no readable date of birth).
 */
async function readAdult(athleteId: string): Promise<boolean | null> {
  try {
    return await consentGiverReads.adult(athleteId);
  } catch (e) {
    warn("footbar consent from 18: age unreadable; the consent is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    return null;
  }
}

/** Who the caller is for the athlete and what the rule says about them. */
export interface ConsentGiverAnswer {
  giver: FootbarConsentGiver;
  /** null when the age could not be read. */
  adult: boolean | null;
  /** null when this caller fits the rule. */
  refusal: FootbarConsentGiverRefusal | null;
}

/** The caller as a consent giver for this athlete (the age unreadable: `adult` null, no refusal). */
export async function consentGiverAnswer(
  a: AuthData,
  access: AthleteAccess,
): Promise<ConsentGiverAnswer> {
  const giver = footbarConsentGiverOf(access.athleteId, await relationsOf(a));
  const adult = await readAdult(access.athleteId);
  return {
    giver,
    adult,
    refusal: adult === null ? null : footbarConsentGiverRefusal({ adult, giver }),
  };
}

/**
 * Why this caller may not record the consent now, or null when they may (the sport check is the
 * caller's: `checkCanConnect`). Assumes the caller already reaches the athlete.
 */
async function recordBlockedReason(
  a: AuthData,
  access: AthleteAccess,
): Promise<BlockedReason | null> {
  const ans = await consentGiverAnswer(a, access);
  if (ans.adult === null) return GIVER_UNKNOWN;
  // Hotfix #6: the athlete's own login is the athlete, whatever else it is (guardian, staff).
  const giver = await ownLoginGiver(a, access.athleteId, ans.giver);
  if (giver === null) return GIVER_UNKNOWN;
  const refusal = footbarConsentGiverRefusal({ adult: ans.adult, giver });
  if (refusal) return { ...refusal, kind: "denied" };
  // A guardian still needs the permission their role gives them (own-children).
  if (giver === "guardian" && !(await allowedForAthlete(a, "wearables.connect", access)))
    return {
      code: "wearables_missing_permission",
      message: "missing permission wearables.connect",
      kind: "denied",
    };
  return null;
}

/** Why the consent can't be recorded: a stable code, the words, and whether it is a decision. */
interface BlockedReason {
  code: ErrorCode;
  message: string;
  kind: "denied" | "unknown";
}

/** The age or the caller could not be read: nobody's decision is taken (fails closed). */
const GIVER_UNKNOWN: BlockedReason = {
  code: "wearables_consent_giver_unknown",
  message: GIVER_UNKNOWN_MESSAGE,
  kind: "unknown",
};

/**
 * Main hotfix #4 (flag off): the age can't be read (no readable birth date, people not answering,
 * or the caller's relationships unreadable), so nobody's decision is taken (fails closed).
 */
const AGE_UNREADABLE: BlockedReason = {
  code: "wearables_consent_age_unreadable",
  message: AGE_UNREADABLE_MESSAGE,
  kind: "unknown",
};

/** A refusal of the rule as a blocked reason (none: null). */
function deniedBy(refusal: FootbarConsentGiverRefusal | null): BlockedReason | null {
  return refusal ? { ...refusal, kind: "denied" } : null;
}

/**
 * The athlete's own decision (main hotfix #4 h3 / h5): taken from 18 by a readable birth date, and
 * only then. Under 18 only a guardian decides (`wearables_guardian_decides`), whatever staff grant
 * the login holds; no readable birth date: `wearables_consent_age_unreadable`.
 */
function ownDecisionReason(adult: boolean | null): BlockedReason | null {
  if (adult === null) return AGE_UNREADABLE;
  return deniedBy(footbarConsentGiverRefusal({ adult, giver: "athlete" }));
}

/**
 * The caller's relationships, read strictly (main hotfix #4 h5): when people does not answer, the
 * caller can't be told apart from the athlete themself, so the consent is refused rather than read
 * as staff's. Null when unreadable.
 */
async function callerRelations(a: AuthData): Promise<Relations | null> {
  try {
    return await relationsOrThrow(a);
  } catch (e) {
    warn("footbar consent: relationships unreadable; the consent is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    return null;
  }
}

/** Whether `relationships` reads the caller as the athlete themself. */
const isSelf = (rel: Relations, access: AthleteAccess) =>
  rel.athleteId != null && rel.athleteId === access.athleteId;

/**
 * Flag off: main hotfix #4 (R6) with hotfix #6. Null when the caller may record the consent.
 * Assumes the caller reaches the athlete and, unless they are the athlete themself, holds
 * `wearables.connect`; run before any consent row is written.
 */
async function hotfixBlockedReason(
  a: AuthData,
  access: AthleteAccess,
  self: boolean,
): Promise<BlockedReason | null> {
  if (self) return ownDecisionReason(await readAdult(access.athleteId));
  // Hotfix #6: the athlete's own login that `relationships` no longer reads as the athlete is
  // still theirs: it records the consent only as the athlete, from 18.
  const own = await ownLoginGiver(a, access.athleteId, "other");
  if (own === null) return GIVER_UNKNOWN;
  const adult = await readAdult(access.athleteId);
  if (own === "athlete") return ownDecisionReason(adult);
  // Anyone else recording it (a guardian through `own-children`, or staff holding the permission
  // unconditionally) does so only for a child by a readable birth date (h4: staff folded in).
  if (adult === null) return AGE_UNREADABLE;
  return adult ? deniedBy(footbarConsentGiverRefusal({ adult, giver: "other" })) : null;
}

/** Throws the refusal for a blocked reason (none: returns). */
function throwBlocked(why: BlockedReason | null): void {
  if (!why) return;
  if (why.kind === "unknown") throw coded.failedPrecondition(why.code, why.message);
  throw coded.permissionDenied(why.code, why.message);
}

/** Not found unless the caller reaches the athlete at all (view or connect). */
async function requireReach(a: AuthData, access: AthleteAccess): Promise<void> {
  if (await allowedForAthlete(a, "wearables.view", access)) return;
  if (await allowedForAthlete(a, "wearables.connect", access)) return;
  throw coded.notFound("wearables_athlete_not_found", "athlete not found");
}

/**
 * Refuses a caller who may not record the Footbar consent for this athlete. Flag off: main hotfix
 * #4 (the athlete themself from 18; a guardian or staff holding `wearables.connect` only for a
 * child; nobody while the age can't be read) with hotfix #6. Flag on: the from-18 rule above, the
 * athlete's own login counted as the athlete (hotfix #6).
 *
 * @throws `wearables_athlete_not_found` (not_found) when the caller doesn't reach the athlete;
 *   `wearables_adult_athlete_decides` / `wearables_guardian_decides` / `wearables_missing_permission`
 *   (permission_denied); `wearables_consent_giver_unknown` / `wearables_consent_age_unreadable`
 *   (failed_precondition) when the age or the caller can't be read.
 */
export async function requireConsentGiver(
  a: AuthData,
  access: AthleteAccess,
  fromEighteen: boolean,
): Promise<void> {
  if (!fromEighteen) {
    const rel = await callerRelations(a);
    if (rel === null) return throwBlocked(AGE_UNREADABLE);
    const self = isSelf(rel, access);
    // The athlete themself needs to see their own record; anyone else needs the permission (an
    // outsider still gets not_found, a coach `wearables_missing_permission`).
    if (self) {
      if (!(await allowedForAthlete(a, "wearables.view", access)))
        throw coded.notFound("wearables_athlete_not_found", "athlete not found");
    } else await requireForAthlete(a, "wearables.connect", access);
    return throwBlocked(await hotfixBlockedReason(a, access, self));
  }
  await requireReach(a, access);
  throwBlocked(await recordBlockedReason(a, access));
}

/**
 * The connection view's answer: null when the caller may record the consent, else the words to
 * show (the sport check is the caller's). Never throws for the rule: an unreadable age is a reason.
 */
export async function connectBlockedReason(
  a: AuthData,
  access: AthleteAccess,
  fromEighteen: boolean,
): Promise<string | null> {
  if (!fromEighteen) {
    const rel = await callerRelations(a);
    if (rel === null) return AGE_UNREADABLE.message;
    const self = isSelf(rel, access);
    if (!self && !(await allowedForAthlete(a, "wearables.connect", access)))
      return "Ask a parent or guardian to connect Footbar";
    return (await hotfixBlockedReason(a, access, self))?.message ?? null;
  }
  return (await recordBlockedReason(a, access))?.message ?? null;
}

/**
 * Refuses a caller who may not disconnect (withdraw the consent). Flag off: whoever holds
 * `wearables.connect`. Flag on: the adult athlete themself may too, and a guardian of an adult
 * athlete may not (the athlete decides); staff holding `wearables.connect` still may.
 */
export async function requireConsentWithdrawer(
  a: AuthData,
  access: AthleteAccess,
  fromEighteen: boolean,
): Promise<void> {
  if (!fromEighteen) return requireForAthlete(a, "wearables.connect", access);
  await requireReach(a, access);
  const ans = await consentGiverAnswer(a, access);
  if (ans.giver === "athlete" && ans.adult === true) return;
  if (ans.giver === "guardian" && ans.adult === true)
    throw coded.permissionDenied(ans.refusal!.code, ans.refusal!.message);
  if (ans.giver === "guardian" && ans.adult === null)
    throw coded.failedPrecondition("wearables_consent_giver_unknown", GIVER_UNKNOWN_MESSAGE);
  await requireForAthlete(a, "wearables.connect", access);
}
