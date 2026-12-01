// Academorix file contract:
// Purpose: Decides who may record (and withdraw) the Footbar data-sharing consent for an athlete under the from-18 rule (ACA-2674): the athlete themself from 18, a guardian under 18, never staff.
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
import {
  allowedForAthlete,
  relationsOf,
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
 *   age unreadable       people unreachable: refused with `wearables_consent_giver_unknown` (fails
 *                        closed; never falls back to "whoever holds wearables.connect"). An athlete
 *                        people does not know, or an unreadable date of birth, counts as under 18.
 *
 * Disconnecting (which withdraws the consent) stays with whoever holds `wearables.connect` (the
 * academy may always stop processing) plus, with the flag on, the adult athlete themself; a
 * guardian of an adult athlete no longer withdraws it for them.
 *
 * Who the caller is comes from people's `relationships` feed (`footbarConsentGiverOf`); the age
 * from people's `anyAthleteUnder18`. Neither is ever taken from the request. With the flag off, or
 * a flag store that cannot be read, nothing changes: whoever holds `wearables.connect` records it.
 */

/** The platform capability flag (global only; `packages/academorix/api/src/core/flags.ts`). */
export const FOOTBAR_CONSENT_FROM_EIGHTEEN_FLAG = "wearables.footbarConsentFromEighteen";

/** The words shown when the athlete's age can't be read right now. */
const GIVER_UNKNOWN_MESSAGE =
  "We couldn't check who gives this consent right now. Try again in a moment";

/**
 * Where the flag and the age are read. A test switches either in its own process by replacing the
 * function (as `incidentKindGate` in safety); handlers never do.
 */
export const consentGiverReads: {
  /** True only for an answer from the flag store that says on; unreadable reads as off. */
  flag: () => Promise<boolean>;
  /** Whether the athlete is 18 or over today (server date of birth); throws when unreadable. */
  adult: (athleteId: string) => Promise<boolean>;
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
    // Unknown here, or an unreadable date of birth: people answers under 18 (the guardian rule).
    const r = await people.anyAthleteUnder18({ athleteIds: [athleteId] });
    return !r.anyUnder18;
  },
};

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
  let adult: boolean | null;
  try {
    adult = await consentGiverReads.adult(access.athleteId);
  } catch (e) {
    warn("footbar consent from 18: age unreadable; the consent is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    adult = null;
  }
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
): Promise<{ code: ErrorCode; message: string; kind: "denied" | "unknown" } | null> {
  const ans = await consentGiverAnswer(a, access);
  if (ans.adult === null)
    return {
      code: "wearables_consent_giver_unknown",
      message: GIVER_UNKNOWN_MESSAGE,
      kind: "unknown",
    };
  if (ans.refusal) return { ...ans.refusal, kind: "denied" };
  // A guardian still needs the permission their role gives them (own-children).
  if (ans.giver === "guardian" && !(await allowedForAthlete(a, "wearables.connect", access)))
    return {
      code: "wearables_missing_permission",
      message: "missing permission wearables.connect",
      kind: "denied",
    };
  return null;
}

/** Not found unless the caller reaches the athlete at all (view or connect). */
async function requireReach(a: AuthData, access: AthleteAccess): Promise<void> {
  if (await allowedForAthlete(a, "wearables.view", access)) return;
  if (await allowedForAthlete(a, "wearables.connect", access)) return;
  throw coded.notFound("wearables_athlete_not_found", "athlete not found");
}

/**
 * Refuses a caller who may not record the Footbar consent for this athlete. Flag off: whoever
 * holds `wearables.connect` (as before). Flag on: the from-18 rule above.
 *
 * @throws `wearables_athlete_not_found` (not_found) when the caller doesn't reach the athlete;
 *   `wearables_adult_athlete_decides` / `wearables_guardian_decides` / `wearables_missing_permission`
 *   (permission_denied); `wearables_consent_giver_unknown` (failed_precondition) when the age
 *   can't be read.
 */
export async function requireConsentGiver(
  a: AuthData,
  access: AthleteAccess,
  fromEighteen: boolean,
): Promise<void> {
  if (!fromEighteen) return requireForAthlete(a, "wearables.connect", access);
  await requireReach(a, access);
  const why = await recordBlockedReason(a, access);
  if (!why) return;
  if (why.kind === "unknown") throw coded.failedPrecondition(why.code, why.message);
  throw coded.permissionDenied(why.code, why.message);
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
  if (!fromEighteen)
    return (await allowedForAthlete(a, "wearables.connect", access))
      ? null
      : "Ask a parent or guardian to connect Footbar";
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
