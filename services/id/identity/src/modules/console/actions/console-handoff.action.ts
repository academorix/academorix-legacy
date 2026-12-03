import { randomBytes } from "node:crypto";

import { api } from "encore.dev/api";

import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { handoffHash } from "../services/console-handoff-redeem.service";
import { db } from "../../../infra/database";
import { sessionIdOf } from "../../identity/actions/session-ref";

/*
 * "Open in console" from the mobile app (spec 054 OD-4, owner decision 2026-10-18, row 4.39).
 *
 *   1. The app calls `POST /identity/console-handoff` with its own session. The answer is a
 *      one-time token: 60 s, single use, bound to the caller's session (so to the user) and to
 *      the academy active on it. Only the token's SHA-256 is stored.
 *   2. The app opens `<console>/handoff#token=…&to=<path>` in Safari. The token rides in the
 *      fragment, which a browser never sends to a server, a log or a Referer.
 *   3. The console page posts it to `POST /auth/console-handoff/redeem` (Better Auth plugin
 *      in console-handoff-redeem.ts, so the answer can set the normal session cookie). Redeeming burns the token on the
 *      first attempt, right or wrong, and creates a console session that is a child of the
 *      phone's session: same user, expiry and second factor, the academy pre-selected, and
 *      signing out on the phone ends it (FK cascade, as for custom hosts).
 *
 * If anything fails the app falls back to the plain console link (Safari's own cookie or
 * sign-in, keeping the path). No Idempotency-Key: each mint is a fresh credential and redeem is
 * single use by construction — a replay must fail, not return the earlier answer.
 */

export const HANDOFF_TTL_MS = 60_000;

interface HandoffResponse {
  /** One-time token for the console's `/handoff` page; valid 60 s, once. */
  token: string;
  expiresAt: string;
}

/** `POST /identity/console-handoff` — a one-time console sign-in for the caller's academy. */
export const createConsoleHandoff = api(
  { expose: true, auth: true, method: "POST", path: "/identity/console-handoff", sensitive: true },
  async (): Promise<HandoffResponse> =>
    guard(async () => {
      const a = caller();
      // A support (impersonation) session never hands itself to a browser.
      if (!sessionIdOf(a) || a.actingFor)
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_open_console",
          "sign in again to open the console",
        );
      if (!a.tenantID)
        throw coded.failedPrecondition(
          "identity_no_active_tenant_switch_tenant_first",
          "no active tenant; switch tenant first",
        );
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);
      await db.exec`
        INSERT INTO console_handoff_tokens (token_hash, session_id, tenant_id, expires_at)
        VALUES (${handoffHash(token)}, ${sessionIdOf(a)}, ${a.tenantID}, ${expiresAt})`;
      // Housekeeping: expired tokens are useless; keep the table small.
      await db.exec`DELETE FROM console_handoff_tokens WHERE expires_at < now() - interval '1 hour'`;
      return { token, expiresAt: expiresAt.toISOString() };
    }),
);
