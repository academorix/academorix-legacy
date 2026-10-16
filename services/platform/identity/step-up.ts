import { fromPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { hit } from "../../lib/rate-limit";
import { getAuth } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";

/*
 * Step-up: a fresh second factor on the session the member is already signed in with
 * (docs/policies/tenant-erasure.md — closing an academy needs one).
 *
 *   POST /identity/me/step-up            the member types a code from their authenticator app;
 *                                        Better Auth verifies it against their TOTP secret and
 *                                        identity stamps `session.stepUpAt`
 *   POST /internal/identity/step-up/fresh  whether a session stepped up in the last 10 minutes
 *
 * Better Auth's own `/two-factor/verify-totp` checks the code for a signed-in session without
 * creating a new one (the session already exists), but it does not count failures for a
 * signed-in session, so identity limits attempts itself: 5 per user per 15 minutes. Only a
 * session credential (cookie or bearer session token) can step up — Better Auth resolves the
 * session from it; a JWT or an API key cannot. Nothing about the code is stored or logged.
 */

/** How long a step-up counts as fresh. */
export const STEP_UP_FRESH_MS = 10 * 60_000;

const STEP_UP_RULE = { bucket: "step-up-user", max: 5, windowMs: 15 * 60_000 };
const CODE = /^\d{6}$/;

interface StepUpRequest {
  /** The 6-digit code from the member's authenticator app. */
  code: string;
  cookie?: Header<"Cookie">;
  authorization?: Header<"Authorization">;
}

export interface StepUpWire {
  /** ISO time until which the session counts as freshly verified. */
  freshUntil: string;
}

export const stepUp = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/step-up" },
  async (req: StepUpRequest): Promise<StepUpWire> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor) throw APIError.permissionDenied("Support access can't confirm for a member");
      if (!a.sessionID || (a.method !== "session_cookie" && a.method !== "bearer"))
        throw APIError.failedPrecondition("Confirm this from the console, signed in with your password");
      const code = req.code.replace(/\s+/g, "");
      if (!CODE.test(code))
        throw APIError.invalidArgument("Enter the 6-digit code from your authenticator app");
      const uid = fromPublicId("user", a.userID);
      await hit(signupAttempts, STEP_UP_RULE, uid);
      const row = await db.queryRow<{ enabled: boolean | null }>`
        SELECT "twoFactorEnabled" AS enabled FROM "user" WHERE id = ${uid}`;
      if (row?.enabled !== true)
        throw APIError.failedPrecondition(
          "Turn on two-step verification (Profile → Security) first, then try again",
        );
      const headers = new Headers();
      if (a.method === "bearer" && req.authorization) headers.set("authorization", req.authorization);
      else if (req.cookie) headers.set("cookie", req.cookie);
      else throw APIError.unauthenticated("invalid or missing credentials");
      let ok = false;
      try {
        await getAuth().api.verifyTOTP({ headers, body: { code } });
        ok = true;
      } catch {
        ok = false;
      }
      if (!ok) throw APIError.permissionDenied("That code didn't match. Check your authenticator app and try again");
      const stamped = await db.queryRow<{ at: Date }>`
        UPDATE "session" SET "stepUpAt" = now()
         WHERE id = ${a.sessionID} AND "userId" = ${uid}
        RETURNING "stepUpAt" AS at`;
      if (!stamped) throw APIError.unauthenticated("invalid or missing credentials");
      return { freshUntil: new Date(stamped.at.getTime() + STEP_UP_FRESH_MS).toISOString() };
    }),
);

/** Internal: whether `sessionId` (from the caller's AuthData) stepped up within 10 minutes. */
export const stepUpFresh = api(
  { expose: false, method: "POST", path: "/internal/identity/step-up/fresh" },
  async (req: { sessionId: string; userId: string }): Promise<{ fresh: boolean }> =>
    guard(async () => {
      const uid = fromPublicId("user", req.userId);
      const row = await db.queryRow<{ at: Date | null }>`
        SELECT "stepUpAt" AS at FROM "session" WHERE id = ${req.sessionId} AND "userId" = ${uid}`;
      const at = row?.at ? new Date(row.at).getTime() : 0;
      return { fresh: at > 0 && Date.now() - at < STEP_UP_FRESH_MS };
    }),
);
