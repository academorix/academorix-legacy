import { fromPublicId } from "@academorix/db";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { api, type Header } from "encore.dev/api";

import { caller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit } from "#lib/rate-limit";
import { isTrustedHostname } from "../../identity/services/better-auth.service";
import { idempotencyStore, passkeyStepUpChallenges, signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import type {
  NativePasskeyAssertionWire,
  PasskeyRequestOptionsWire,
} from "../../identity/actions/passkey-sign-in.action";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { recordLockEvent } from "../../session_lock/events/session-lock-events.event";
import {
  passkeyOriginAllowed,
  reportedOrigin,
} from "../../session_lock/functions/session-lock-rule.function";
import { rotateCallerSession } from "../../identity/actions/session-rotation";
import {
  auditStepUp,
  STEP_UP_LIMIT,
  stampSecondFactor,
  type StepUpResponse,
} from "./step-up.action";
import { sessionIdOf } from "../../identity/actions/session-ref";

/*
 * Step-up with a passkey on the EXISTING session (CTO 27 Nov 2026; the lock screen's "Unlock" and
 * Ops's "Confirm it's you"):
 *
 *   POST /identity/me/step-up/passkey/options   the request options: this account's passkeys only,
 *                                                a 2-minute ceremony, a challenge bound to this
 *                                                session (cache, 5 minutes, single use)
 *   POST /identity/me/step-up/passkey/verify    check one assertion against the stored key, move its
 *                                                counter on, stamp this session's `secondFactorAt`
 *                                                and `secondFactor = passkey`
 *
 * Why not a passkey sign-in (what Ops did before): a sign-in mints a NEW session and the page then
 * revoked the old one, which reset the session's academy (`activeTenantId`), broke every other tab
 * and every request in flight, and sent a "new sign-in" alert. Proving the factor on the session
 * the person already has is enough: the challenge is bound to this session, the assertion must be
 * made with one of THIS account's passkeys (looked up by account and credential id, never by the
 * credential alone), and the origin it reports must be one of our own hosts on the relying party.
 *
 * The wrong-code limits of today's step-up apply (STEP_UP_LIMIT, 5 per 15 minutes per member,
 * shared with the code path). Refused inside an Impersonation Session (an operator never proves
 * the member's factor). A failure is one answer for every reason and a `step_up.failed` event.
 * ACA-2769: a success is audited with the way (`passkey`), in the academy's log or, for an
 * operator, the operator trail (step-up.ts `auditStepUp`), and replaces the session's token
 * (session-rotation.ts), as the code path does.
 */

/** The ceremony's own timeout: the browser closes its sheet after this. */
export const PASSKEY_STEP_UP_TIMEOUT_MS = 120_000;
/** How long an issued challenge may be answered. */
const CHALLENGE_TTL_MS = 5 * 60_000;

const TRANSPORTS: readonly AuthenticatorTransportFuture[] = [
  "ble",
  "cable",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
];
const transportsOf = (v: string | null): AuthenticatorTransportFuture[] =>
  (v ?? "")
    .split(",")
    .map((t) => t.trim())
    .flatMap((t) => TRANSPORTS.filter((known) => known === t));

/**
 * The refusal of a passkey step-up. It offers no code (ACA-2765): the account may have none, and the
 * page adds "or use another way" itself only when the server's list of ways holds one.
 */
export const STEP_UP_PASSKEY_FAILED = "that passkey couldn't confirm it's you; try again";

function sessionCaller() {
  const a = caller();
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  const sessionID = sessionIdOf(a);
  if (!sessionID)
    throw coded.failedPrecondition("identity_sign_in_again_to_confirm", "sign in again to confirm");
  return { a, sessionID };
}

export interface PasskeyStepUpOptionsResponse {
  options: PasskeyRequestOptionsWire;
}

export const passkeyStepUpOptions = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/step-up/passkey/options",
    sensitive: true,
    tags: ["personal", "lock-open"],
  },
  async (): Promise<PasskeyStepUpOptionsResponse> =>
    guard(async () => {
      const { a, sessionID } = sessionCaller();
      const uid = fromPublicId("user", a.userID);
      const keys = await db.queryAll<{ credentialID: string; transports: string | null }>`
        SELECT "credentialID", transports FROM passkey WHERE "userId" = ${uid}`;
      if (!keys.length)
        throw coded.failedPrecondition(
          "identity_step_up_no_passkey",
          "this account has no passkey",
        );
      const options = await generateAuthenticationOptions({
        rpID: envConfig().passkeyRpId,
        allowCredentials: keys.map((k) => ({
          id: k.credentialID,
          transports: transportsOf(k.transports),
        })),
        userVerification: "preferred",
        timeout: PASSKEY_STEP_UP_TIMEOUT_MS,
      });
      await passkeyStepUpChallenges.set(
        { session: sessionID },
        { challenge: options.challenge, issuedAt: Date.now() },
      );
      return {
        options: {
          challenge: options.challenge,
          rpId: options.rpId,
          timeout: options.timeout,
          userVerification: options.userVerification,
          allowCredentials: (options.allowCredentials ?? []).map((c) => ({
            id: c.id,
            type: c.type,
            ...(c.transports?.length ? { transports: [...c.transports] } : {}),
          })),
        },
      };
    }),
);

interface PasskeyStepUpVerifyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The browser's assertion (AuthenticationResponseJSON). */
  response: NativePasskeyAssertionWire;
}

export const passkeyStepUpVerify = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/step-up/passkey/verify",
    tags: ["personal", "lock-open"],
    sensitive: true,
  },
  async (req: PasskeyStepUpVerifyRequest): Promise<StepUpResponse> =>
    guard(async () => {
      const { a, sessionID } = sessionCaller();
      const proved = await idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `stepUpPasskey:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          await hit(signupAttempts, STEP_UP_LIMIT, a.userID);
          const failed = async (reason: string) => {
            await recordSecurityEvent({
              action: "step_up.failed",
              actorId: a.userID,
              realm: a.realm ?? null,
              details: { factor: "passkey", reason },
            });
            return coded.permissionDenied("identity_step_up_bad_passkey", STEP_UP_PASSKEY_FAILED);
          };
          // Single use: whatever happens next, this challenge is spent.
          const pending = await passkeyStepUpChallenges.get({ session: sessionID });
          await passkeyStepUpChallenges.delete({ session: sessionID }).catch(() => undefined);
          if (!pending || Date.now() - pending.issuedAt > CHALLENGE_TTL_MS)
            throw await failed("challenge");
          const rpId = envConfig().passkeyRpId;
          const origin = reportedOrigin(req.response?.response?.clientDataJSON ?? "");
          if (!origin || !passkeyOriginAllowed(origin, rpId, isTrustedHostname))
            throw await failed("origin");
          const uid = fromPublicId("user", a.userID);
          const key = await db.queryRow<{
            id: string;
            credentialID: string;
            publicKey: string;
            counter: number;
            transports: string | null;
          }>`
            SELECT id, "credentialID", "publicKey", counter, transports FROM passkey
            WHERE "userId" = ${uid} AND "credentialID" = ${req.response?.id ?? ""}`;
          if (!key) throw await failed("credential");
          // A malformed assertion throws; a wrong signature answers verified: false. Same refusal.
          const v = await verifyAuthenticationResponse({
            response: { ...req.response, clientExtensionResults: {} },
            expectedChallenge: pending.challenge,
            expectedOrigin: origin,
            expectedRPID: rpId,
            credential: {
              id: key.credentialID,
              publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64")),
              counter: key.counter,
              transports: transportsOf(key.transports),
            },
            requireUserVerification: false,
          }).catch(() => null);
          if (!v?.verified) throw await failed("signature");
          await db.exec`UPDATE passkey SET counter = ${v.authenticationInfo.newCounter}
            WHERE id = ${key.id}`;
          const confirmedAt = await stampSecondFactor(sessionID, uid, "passkey");
          await auditStepUp(a, "passkey", confirmedAt);
          await recordSecurityEvent({
            action: "step_up.succeeded",
            actorId: a.userID,
            realm: a.realm ?? null,
            details: { factor: "passkey" },
          });
          if (a.sessionLocked)
            await recordLockEvent(a, "session.unlocked", "passkey", Date.parse(confirmedAt));
          return { confirmedAt };
        },
      );
      // A new token for the proved session, outside the replay store (a token is never kept there).
      return { ...proved, ...(await rotateCallerSession(a, "step_up")) };
    }),
);
