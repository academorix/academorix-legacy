import { randomBytes } from "node:crypto";

import { toPublicId, tryFromPublicId } from "@academorix/db";
import { cleanHostname, emailDomainOf } from "@academorix/domain";
import { normalizeEmail } from "@academorix/identity";
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { hit, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import {
  completePage,
  fixConn,
  newState,
  startUrlFor,
  STATE_TTL_MS,
  subjectHashOf,
  type ConnectionRow,
  type SsoClaims,
  type UsedState,
} from "../../sso/actions/sso.action";
import {
  reauthenticatedSince,
  safeStepUpPath,
  stepUpConfirms,
  stepUpReturnUrl,
} from "./sso-step-up-rule";
import { sessionIdOf } from "./session-ref";

/*
 * Single sign-on step-up before a record that names a person (AuthRealmStates F, CTO 28 Nov 2026).
 * In an authority's realm (and an organization's) a recent sign-in is not enough: the person
 * confirms again through the realm's own identity provider, and the session that asked is stamped
 * with `ssoStepUpAt`. lib/step-up.ts `requireFreshSsoStepUp` then opens named records for the
 * realm's own confirmation window, its sign-in policy's `stepUp.minutes` (5, 10 or 30; board F's
 * "and again after 10 minutes" is the default), the same number the apps show.
 *
 * A real re-authentication (auth realm r2): the round trip asks the provider to sign the person in
 * again (OIDC `prompt=login` + `max_age=0`, SAML `ForceAuthn`), and the answer's moment of sign-in
 * (`auth_time` / `AuthnInstant`) must fall inside this round trip. An answer from a session the
 * provider already held, or one with no moment at all, is refused and nothing is stamped
 * (`not_reauthenticated`).
 *
 *   POST /identity/me/step-up/sso   { returnHost, returnPath }  →  { startUrl, provider }
 *     the provider round trip for the caller's realm (its configured connection), back to a path
 *     of a host that realm owns. The state remembers who asked and which session.
 *   the provider's answer (sso-routes.ts `finish`, purpose `step_up`) →  `finishSsoStepUp`
 *     stamps that session only when the verified answer names the person who asked
 *     (sso-step-up-rule.ts): another person's answer never counts, never for an Impersonation
 *     Session, never for a session of another realm or one that ended. No session is created and
 *     no role changes: a step-up is a confirmation, not a sign-in.
 *
 * Refused inside a support session; at most 10 starts per 15 minutes per person. Every outcome is
 * a security event (`step_up.succeeded` / `step_up.failed`, factor `sso`, the reason word only).
 */

const SSO_STEP_UP_LIMIT: RateLimitRule = {
  bucket: "sso-step-up-user",
  max: 10,
  windowMs: 15 * 60_000,
};

interface BeginSsoStepUpRequest {
  /** Accepted so every write carries one; a step-up start is a new provider round trip each time. */
  idempotencyKey?: Header<"Idempotency-Key">;
  /** The realm host the person is on (`oversight.nysa.example`); it must be one the realm owns. */
  returnHost: string;
  /** Where on that host to come back (a plain path; anything else is `/`). */
  returnPath?: string;
}

export interface BeginSsoStepUpResponse {
  /** The provider's sign-in page for this confirmation. */
  startUrl: string;
  /** The connection's label ("NYSA single sign-on", "Microsoft Entra ID"), for the button. */
  provider: string;
}

const unavailable = () =>
  coded.failedPrecondition(
    "identity_sso_step_up_unavailable",
    "this sign-in has no single sign-on to confirm with",
  );

/** `POST /identity/me/step-up/sso` — start a single sign-on confirmation for this session. */
export const beginSsoStepUp = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/step-up/sso",
    sensitive: true,
    tags: ["personal", "lock-open"],
  },
  async (req: BeginSsoStepUpRequest): Promise<BeginSsoStepUpResponse> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      if (!sessionIdOf(a))
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_confirm",
          "sign in again to confirm",
        );
      const realm = a.realm ?? null;
      if (!realm || (realm.kind !== "authority" && realm.kind !== "organization"))
        throw unavailable();
      await hit(signupAttempts, SSO_STEP_UP_LIMIT, a.userID);
      const conn = fixConn(
        await db.queryRow<ConnectionRow>`
          SELECT * FROM sso_connections
          WHERE realm_kind = ${realm.kind} AND realm_id = ${realm.id} AND status = 'configured'`,
      );
      if (!conn) throw unavailable();
      // Back only to a host of this very realm (never anywhere a request names).
      const host = cleanHostname(req.returnHost);
      const owner = host ? (await tenancy.realmByHost({ host })).realm : null;
      if (!host || !owner || owner.kind !== realm.kind || owner.id !== realm.id)
        throw coded.invalidArgument(
          "identity_sso_step_up_return_invalid",
          "come back to this realm's own address",
        );
      const verifier = conn.protocol === "oidc" ? randomBytes(32).toString("base64url") : undefined;
      const nonce = conn.protocol === "oidc" ? randomBytes(16).toString("base64url") : undefined;
      const state = await newState({
        connectionId: conn.id,
        purpose: "step_up",
        returnHost: host,
        startedBy: a.userID,
        sessionId: sessionIdOf(a),
        returnPath: safeStepUpPath(req.returnPath),
        ...(verifier ? { verifier } : {}),
        ...(nonce ? { nonce } : {}),
      });
      return {
        startUrl: await startUrlFor(conn, state, { verifier, nonce, forceReauth: true }),
        provider: conn.label,
      };
    }),
);

/** Stamp the session that asked, if it is still the asker's, live, its own and of this realm. */
async function stampSession(
  sessionId: string,
  userId: string,
  conn: Pick<ConnectionRow, "realm_kind" | "realm_id">,
): Promise<boolean> {
  const uuid = tryFromPublicId("user", userId);
  if (!uuid) return false;
  const row = await db.queryRow<{ id: string }>`
    UPDATE "session" SET "ssoStepUpAt" = now()
    WHERE id = ${sessionId} AND "userId" = ${uuid} AND "expiresAt" > now()
      AND "impersonationId" IS NULL
      AND "realmKind" = ${conn.realm_kind} AND "realmId" = ${conn.realm_id}
    RETURNING id`;
  return row !== null;
}

/**
 * The provider's verified answer to a step-up: stamp the asking session when the answer names the
 * person who asked, and say where the browser goes (the realm host, the outcome in the fragment).
 */
export async function finishSsoStepUp(
  conn: ConnectionRow,
  state: UsedState,
  claims: SsoClaims,
  now = Date.now(),
): Promise<string> {
  const email = claims.email ? normalizeEmail(claims.email) : null;
  const domain = emailDomainOf(email);
  const [onDomain, linked, byEmail] = await Promise.all([
    domain
      ? db.queryRow<{ x: number }>`
          SELECT 1 AS x FROM sso_domains
          WHERE connection_id = ${conn.id} AND domain = ${domain} AND status = 'verified'`
      : Promise.resolve(null),
    db.queryRow<{ user_id: string }>`
      SELECT user_id FROM sso_identities
      WHERE connection_id = ${conn.id} AND subject_hash = ${subjectHashOf(conn.id, claims.subject)}`,
    email
      ? db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`
      : Promise.resolve(null),
  ]);
  const confirms = stepUpConfirms(state.started_by, {
    linkedUserId: linked?.user_id ?? null,
    emailUserId: byEmail ? toPublicId("user", byEmail.id) : null,
    emailOnDomain: onDomain !== null,
  });
  // The provider signed the person in during this round trip, not before it started.
  const startedAt = new Date(state.expires_at).getTime() - STATE_TTL_MS;
  const fresh = reauthenticatedSince(claims.authAt, startedAt, now);
  const stamped =
    confirms && fresh && state.started_by && state.session_id
      ? await stampSession(state.session_id, state.started_by, conn)
      : false;
  const reason = !confirms
    ? "not_the_same_person"
    : !fresh
      ? "not_reauthenticated"
      : stamped
        ? null
        : "session_ended";
  await recordSecurityEvent({
    action: stamped ? "step_up.succeeded" : "step_up.failed",
    actorId: state.started_by,
    realm: { kind: conn.realm_kind, id: conn.realm_id },
    details: { factor: "sso", ...(reason ? { reason } : {}) },
  });
  // A step-up always starts with a host of the realm; a state without one ends on the auth page.
  if (!state.return_host) return completePage({ error: "sso_failed" });
  return stepUpReturnUrl(
    state.return_host,
    state.return_path,
    stamped ? "confirmed" : "failed",
    reason,
  );
}
