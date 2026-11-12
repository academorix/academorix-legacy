import { createHash, randomBytes } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import { caller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { customDomainRemoved } from "../tenancy/events";
import { signupAttempts } from "./cache";
import { db } from "./db";
import { membershipOf } from "./membership-store";

/*
 * Sign-in on an academy's custom domain (ADR-0014 §4, row 15.23).
 *
 * A custom host (`portal.example.com`) can't share the academorix.com session cookie, so:
 *   1. the custom host sends the browser to the auth host with `return=<host>`, its own `state`
 *      and a PKCE `code_challenge` (S256);
 *   2. the signed-in auth host calls `POST /identity/custom-host/authorize`: the host must be a
 *      verified console custom domain of an academy the caller belongs to, else `not_found`
 *      (the redirect allow-list — no open redirect, no existence leak). It answers a one-time
 *      code (60 s, single use; only its hash is stored);
 *   3. the custom host's Worker calls `POST /identity/custom-host/exchange` with the code and the
 *      PKCE verifier and gets a new session token bound to that host, which it sets as a
 *      host-only `__Host-` cookie.
 *
 * The new session is a child of the auth-host session: signing out there deletes it (FK
 * cascade), and removing the domain deletes every session on that host (subscription below).
 *
 * No Idempotency-Key: authorize mints a fresh short-lived code each call and exchange is single
 * use by construction — a replay must fail, not return the earlier token.
 */

const CODE_TTL_MS = 60_000;

const EXCHANGE_LIMIT = {
  bucket: "custom-host-exchange-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** A PKCE S256 challenge or verifier: base64url, 43–128 chars (RFC 7636). */
const PKCE_VALUE = /^[A-Za-z0-9_~.-]{43,128}$/;

export const sha256url = (s: string) => createHash("sha256").update(s).digest("base64url");

/** Whether `verifier` is the PKCE (S256) pre-image of `challenge`. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  return PKCE_VALUE.test(verifier) && sha256url(verifier) === challenge;
}

/** A hostname as the custom host sends it: lower case, no port, no trailing dot. */
export function cleanHost(input: string): string | null {
  const h = input.trim().toLowerCase().replace(/\.$/, "");
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h) ? h : null;
}

interface AuthorizeRequest {
  /** The custom domain to return to (`portal.example.com`). */
  host: string;
  /** PKCE S256 challenge from the custom host. */
  codeChallenge: string;
}

interface AuthorizeResponse {
  /** One-time code for the custom host's callback; valid 60 s, once. */
  code: string;
  expiresAt: string;
}

/** `POST /identity/custom-host/authorize` — a one-time code for a verified custom domain. */
export const authorizeCustomHost = api(
  { expose: true, auth: true, method: "POST", path: "/identity/custom-host/authorize" },
  async (req: AuthorizeRequest): Promise<AuthorizeResponse> =>
    guard(async () => {
      const a = caller();
      if (!a.sessionID || a.actingFor)
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_open",
          "sign in again to open this academy's address",
        );
      const host = cleanHost(req.host);
      if (!PKCE_VALUE.test(req.codeChallenge ?? ""))
        throw coded.invalidArgument(
          "identity_code_challenge_is_not_valid",
          "code challenge is not valid",
        );
      const { tenantId } = host ? await tenancy.customHostTenant({ host }) : { tenantId: null };
      // One answer for "not a domain" and "not your academy": no existence leak.
      if (!host || !tenantId || !(await membershipOf(a.userID, tenantId)))
        throw coded.notFound("identity_address_not_found", "address not found");
      const code = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + CODE_TTL_MS);
      await db.exec`
        INSERT INTO custom_host_codes (code_hash, session_id, tenant_id, host, code_challenge, expires_at)
        VALUES (${sha256url(code)}, ${a.sessionID}, ${tenantId}, ${host}, ${req.codeChallenge}, ${expiresAt})`;
      // Housekeeping: expired codes are useless; keep the table small.
      await db.exec`DELETE FROM custom_host_codes WHERE expires_at < now() - interval '1 hour'`;
      return { code, expiresAt: expiresAt.toISOString() };
    }),
);

interface ExchangeRequest {
  host: string;
  code: string;
  codeVerifier: string;
}

interface ExchangeResponse {
  /** The custom host's session token — the Worker sets it as a host-only `__Host-` cookie. */
  token: string;
  expiresAt: string;
}

/**
 * `POST /identity/custom-host/exchange` — public on purpose: the custom host's Worker has no
 * session yet. The code is burnt on the first attempt, right or wrong.
 */
export const exchangeCustomHostCode = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/custom-host/exchange",
    sensitive: true,
  },
  async (req: ExchangeRequest): Promise<ExchangeResponse> =>
    guard(async () => {
      await hitIp(signupAttempts, EXCHANGE_LIMIT);
      const refused = () =>
        coded.permissionDenied(
          "identity_sign_in_link_expired_sign",
          "sign-in link expired; sign in again",
        );
      const used = await db.queryRow<{
        session_id: string;
        tenant_id: string;
        host: string;
        code_challenge: string;
      }>`
        UPDATE custom_host_codes SET used_at = now()
        WHERE code_hash = ${sha256url(req.code ?? "")} AND used_at IS NULL AND expires_at > now()
        RETURNING session_id, tenant_id, host, code_challenge`;
      if (
        !used ||
        used.host !== cleanHost(req.host) ||
        !pkceMatches(req.codeVerifier ?? "", used.code_challenge)
      )
        throw refused();
      // The domain may have been removed in the last 60 s.
      const { tenantId } = await tenancy.customHostTenant({ host: used.host });
      if (tenantId !== used.tenant_id) throw refused();
      const token = randomBytes(24).toString("base64url");
      // A child of the auth-host session: same user, expiry and second factor; never outlives it.
      const row = await db.queryRow<{ expiresAt: Date; userId: string }>`
        INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent",
          "userId", "activeTenantId", "secondFactor", "customHost", "parentSessionId")
        SELECT ${uuidv7()}, p."expiresAt", ${token}, now(), now(), NULL, 'academorix-custom-host',
          p."userId", ${used.tenant_id}, p."secondFactor", ${used.host}, p.id
        FROM "session" p
        WHERE p.id = ${used.session_id} AND p."expiresAt" > now() AND p."impersonationId" IS NULL
        RETURNING "expiresAt", "userId"`;
      if (!row) throw refused();
      // Membership may have ended since authorize.
      if (!(await membershipOf(toPublicId("user", row.userId), used.tenant_id))) {
        await db.exec`DELETE FROM "session" WHERE token = ${token}`;
        throw refused();
      }
      return { token, expiresAt: new Date(row.expiresAt).toISOString() };
    }),
);

/**
 * Removing a custom domain revokes every session signed in on it (ADR-0014 §7), and every
 * desktop-app session that was signed in from one of them (desktop-sign-in.ts carries the host):
 * the app may have switched academy since, so those go by the host alone.
 */
export async function onCustomDomainRemoved(e: { hostname: string; tenantId: string }) {
  await db.exec`
    DELETE FROM "session" WHERE "customHost" = ${e.hostname} AND "activeTenantId" = ${e.tenantId}`;
  await db.exec`
    DELETE FROM "session" WHERE "customHost" = ${e.hostname} AND "client" = 'desktop'`;
  await db.exec`DELETE FROM custom_host_codes WHERE host = ${e.hostname}`;
  await db.exec`DELETE FROM desktop_sign_in_codes WHERE custom_host = ${e.hostname}`;
}

export const _customDomainRemoved = new Subscription(
  customDomainRemoved,
  "identity-custom-domain-removed",
  { handler: onCustomDomainRemoved },
);
