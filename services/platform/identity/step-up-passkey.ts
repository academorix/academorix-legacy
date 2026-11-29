import { fromPublicId } from "@academorix/db";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";

import { caller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { hit, type RateLimitRule } from "../../lib/rate-limit";
import { isTrustedHostname } from "./better-auth";
import { idempotencyStore, passkeyStepUpChallenges, signupAttempts } from "./cache";
import { db } from "./db";
import type { NativePasskeyAssertionWire, PasskeyRequestOptionsWire } from "./passkey-sign-in";
import { recordSecurityEvent } from "./security-events-store";
import { recordLockEvent } from "./session-lock-events";
import { passkeyClientErrorOf, passkeyOriginAllowed, reportedOrigin } from "./session-lock-rule";
import { STEP_UP_LIMIT, stampSecondFactor } from "./step-up";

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

export const STEP_UP_PASSKEY_FAILED =
  "that passkey couldn't confirm it's you; try again or use a code";

function sessionCaller() {
  const a = caller();
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  if (!a.sessionID)
    throw coded.failedPrecondition("identity_sign_in_again_to_confirm", "sign in again to confirm");
  return { a, sessionID: a.sessionID };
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
          "this account has no passkey: use a code instead",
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
  },
  async (req: PasskeyStepUpVerifyRequest): Promise<{ confirmedAt: string }> =>
    guard(async () => {
      const { a, sessionID } = sessionCaller();
      return idempotent(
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
    }),
);

/** At most this many reports per member per 15 minutes reach the trail; the rest are dropped. */
export const PASSKEY_REPORT_LIMIT = {
  bucket: "step-up-passkey-report",
  max: 20,
  windowMs: 15 * 60_000,
} as const satisfies RateLimitRule;

/**
 * `POST /identity/me/step-up/passkey/failed` — the page says a passkey ceremony failed in the
 * browser and with which error name (ACA-2707: a ceremony that never reaches `verify` was invisible
 * in the traces). Recorded as a `passkey.ceremony_failed` security event and an info log line with
 * the name and the relying party id only. Changes nothing for the session and is not a failed
 * step-up (it never counts against the step-up or code limits). Its own limit keeps the trail
 * small; a report over it is dropped quietly.
 */
export const reportPasskeyFailure = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/step-up/passkey/failed",
    tags: ["personal", "lock-open"],
  },
  async (req: {
    idempotencyKey?: Header<"Idempotency-Key">;
    /** The browser's error name (`DOMException.name`). */
    code: string;
  }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor) return { recorded: false };
      const code = passkeyClientErrorOf(req.code);
      const allowed = await hit(signupAttempts, PASSKEY_REPORT_LIMIT, a.userID).then(
        () => true,
        () => false,
      );
      if (!allowed) return { recorded: false };
      const rpId = envConfig().passkeyRpId;
      info("passkey step-up: the browser ceremony failed", {
        code,
        rpId,
        operator: a.operator === true,
      });
      await recordSecurityEvent({
        action: "passkey.ceremony_failed",
        actorId: a.userID,
        realm: a.realm ?? null,
        details: { code, rpId },
      });
      return { recorded: true };
    }),
);
