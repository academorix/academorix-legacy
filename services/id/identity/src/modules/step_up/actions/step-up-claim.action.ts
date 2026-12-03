/**
 * @file step-up-claim.action.ts
 * @description Purpose: identity's step-up ledger for the "Confirm it's you" policy (ACA-3565,
 * board SettingsStepUp: "Deleting a team in that time would still ask: each kind of change has its
 * own window"). A service asks, after its own fresh check, whether the session's latest proof may
 * confirm this kind of change; the first kind that uses a proof owns it, "Every time" spends it.
 * Boundary: only the decision and the ledger; the act's window and factor come from the policy
 * rule (@academorix/domain step-up-policy.ts) and the calling service's `requireStepUpFor`.
 * Governing contract: services/platform/service-kit/step-up-policy.ts.
 *
 *   POST /internal/identity/me/step-up/claim   { act, windowMinutes }  ->  { ok }
 *
 * - The caller's own session only (AuthData passed along by the calling service); never inside a
 *   support session; no session (an API key, server-built AuthData) is never ok.
 * - Only a proof the step-up endpoints made counts (`stepUpProofs`, written by `stampSecondFactor`):
 *   a sign-in is not a confirmation for these acts. It must be inside the window (never past an
 *   hour, never dated more than a minute ahead) and of the factor the act takes (strong: a passkey,
 *   an app code or a backup code, never the emailed code).
 * - The binding is written once (`setIfNotExists`), so two requests racing on one proof never both
 *   claim it for two kinds.
 * - Any failure answers `ok: false` through the caller's catch: the act asks again (fail closed).
 */
import {
  STEP_UP_ACTIONS,
  isStepUpAction,
  stepUpClaimDecision,
  stepUpFactorOf,
  stepUpSingleUse,
  type StepUpProofClaim,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { CacheKeyExists } from "encore.dev/storage/cache";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { STEP_UP_MAX_WINDOW_MINUTES, STRONG_SECOND_FACTORS } from "#lib/step-up";
import { stepUpClaims, stepUpProofs } from "../../../infra/cache";
import { sessionIdOf } from "../../identity/actions/session-ref";

export interface ClaimStepUpProofRequest {
  /** The kind of change (a `StepUpAction` of @academorix/domain). */
  act: string;
  /** The act's window for this caller, in minutes (1 to 60). */
  windowMinutes: number;
}

export interface ClaimStepUpProofResponse {
  /** Whether the session's latest proof confirms this kind of change now. */
  ok: boolean;
}

const STRONG: readonly string[] = STRONG_SECOND_FACTORS;

/** A recorded claim read back from the cache, or null when it isn't one. */
function claimOf(v: { act: string; single: boolean } | undefined): StepUpProofClaim | null {
  if (!v || !isStepUpAction(v.act)) return null;
  return { act: v.act, single: v.single === true };
}

export const claimStepUpProof = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/identity/me/step-up/claim",
  },
  async (req: ClaimStepUpProofRequest): Promise<ClaimStepUpProofResponse> =>
    guard(() => claimStepUpProofFor(caller(), req)),
);

/**
 * The ledger's answer for caller `a` (the body of `claimStepUpProof`): also called in process by
 * identity's own policy acts (API keys, api-keys.action.ts), whose caller is the request's own.
 */
export async function claimStepUpProofFor(
  a: AuthData,
  req: ClaimStepUpProofRequest,
): Promise<ClaimStepUpProofResponse> {
  if (!isStepUpAction(req.act))
    throw coded.invalidArgument(
      "invalid_input",
      `act must be one of ${STEP_UP_ACTIONS.join(", ")}`,
    );
  const act = req.act;
  if (
    !Number.isFinite(req.windowMinutes) ||
    req.windowMinutes <= 0 ||
    req.windowMinutes > STEP_UP_MAX_WINDOW_MINUTES
  )
    throw coded.invalidArgument("invalid_input", "windowMinutes must be 1 to 60");
  if (a.actingFor) return { ok: false };
  const session = sessionIdOf(a);
  if (!session) return { ok: false };
  const proof = await stepUpProofs.get({ session });
  if (!proof) return { ok: false };
  const now = Date.now();
  if (proof.at > now + 60_000 || now - proof.at > req.windowMinutes * 60_000) return { ok: false };
  if (stepUpFactorOf(act) === "strong" && !STRONG.includes(proof.factor)) return { ok: false };
  const key = { session, proof: String(proof.at) };
  const mine: StepUpProofClaim = { act, single: stepUpSingleUse(act) };
  let decision = stepUpClaimDecision(null, act);
  try {
    await stepUpClaims.setIfNotExists(key, mine);
  } catch (e) {
    if (!(e instanceof CacheKeyExists)) throw e;
    const held = claimOf(await stepUpClaims.get(key));
    // A record that can't be read back is no binding to reuse: ask again.
    decision = held ? stepUpClaimDecision(held, act) : "refuse";
  }
  return { ok: decision !== "refuse" };
}
