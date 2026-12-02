import { createHash, randomBytes } from "node:crypto";

import { classifyHost } from "@academorix/domain";
import { toPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { hostMap } from "#lib/host-map";
import { coded, guard } from "#lib/errors";
import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import {
  customDomainRemoved,
  realmHostRemoved,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { authorityPrincipalOf } from "../services/authority-principal-store.service";
import { parentIdleFor } from "../services/realm-policy.service";
import { membershipOf } from "../services/membership-store.service";
import { guestRoleRefusalMessage, heldGuestRole } from "./org-sso-sign-in";
import { sessionIdOf } from "./session-ref";

/*
 * Sign-in on a realm's own host (ADR-0014 §4, row 15.23; generalised by sign-in by realm, step b,
 * cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md): an academy's verified custom domain, an
 * organization's or an authority's verified host (tenancy realms.ts).
 *
 * A custom host (`portal.example.com`) can't share the academorix.com session cookie, so:
 *   1. the custom host sends the browser to the auth host with `return=<host>`, its own `state`
 *      and a PKCE `code_challenge` (S256);
 *   2. the signed-in auth host calls `POST /identity/custom-host/authorize`: the host must be a
 *      registered host of a realm the caller belongs to (academy membership, organization role,
 *      authority membership from step c), else `not_found`
 *      (the redirect allow-list — no open redirect, no existence leak). It answers a one-time
 *      code (60 s, single use; only its hash is stored);
 *   3. the custom host's Worker calls `POST /identity/custom-host/exchange` with the code and the
 *      PKCE verifier and gets a new session token bound to that host and naming its realm
 *      (`realmKind`, `realmId`), which it sets as a host-only `__Host-` cookie. An organization's or
 *      authority's session has no active academy. `/identity/realm-host/*` are the same calls.
 *
 * The new session is a child of the auth-host session: signing out there deletes it (FK
 * cascade), and removing the domain deletes every session on that host (subscription below).
 * It runs no Better Auth sign-in hook, so the exchange asks the organization guest rule itself
 * (org-sso-sign-in.ts `heldGuestRole`, auth realm r3): a guest holding an owner, admin or
 * forbidden academy-level role of a strict organization gets no child session.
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
  /** The realm's host to return to (`portal.example.com`, `signin.elitegroup.ae`). */
  host: string;
  /** PKCE S256 challenge from the custom host. */
  codeChallenge: string;
}

interface AuthorizeResponse {
  /** One-time code for the custom host's callback; valid 60 s, once. */
  code: string;
  expiresAt: string;
}

/** A realm a host may sign in to by redirect: an academy, an organization or an authority. */
export type HostRealmKind = "academy" | "organization" | "authority";

export interface HostRealm {
  kind: HostRealmKind;
  /** `ten_…`, `acc_…` or `aut_…`. */
  id: string;
  /** The academy for an academy realm; null otherwise. */
  tenantId: string | null;
}

/** What the allow-list reads, injectable for tests. */
export interface RealmHostDeps {
  realmOf(host: string): Promise<HostRealm | null>;
  belongs(userId: string, realm: HostRealm): Promise<boolean>;
  /**
   * The organization whose guest rule the person breaks (a guest holding an owner, admin or
   * forbidden academy-level role there; Better Auth user id), or null. Throws when it can't be read.
   */
  guestRoleIn(userUuid: string): Promise<string | null>;
}

/**
 * The realm a host signs in to by redirect, or null: only a registered custom host (an academy's
 * verified console domain, an organization's or an authority's verified host). `<slug>.<apex>`,
 * the platform and Ops hosts share (or never take) the academorix.com cookie and are refused.
 */
async function realmOfHost(host: string): Promise<HostRealm | null> {
  if (classifyHost(host, hostMap())?.kind !== "custom") return null;
  const { realm } = await tenancy.realmByHost({ host });
  if (!realm?.id) return null;
  if (realm.kind !== "academy" && realm.kind !== "organization" && realm.kind !== "authority")
    return null;
  return { kind: realm.kind, id: realm.id, tenantId: realm.tenantId };
}

/** Whether the person belongs to the realm: an academy membership, an organization role. */
async function belongsTo(userId: string, realm: HostRealm): Promise<boolean> {
  if (realm.kind === "academy")
    return !!realm.tenantId && !!(await membershipOf(userId, realm.tenantId));
  if (realm.kind === "organization")
    return !!(await tenancy.organizationRoleOf({ accountId: realm.id, userId })).role;
  // An official of the authority (active, the authority active): authority-members.ts.
  return !!(await authorityPrincipalOf(userId, realm.id));
}

export const liveRealmHostDeps: RealmHostDeps = {
  realmOf: realmOfHost,
  belongs: belongsTo,
  guestRoleIn: async (userUuid) => (await heldGuestRole(userUuid))?.name ?? null,
};

/**
 * Mint a one-time code for a realm host (the allow-list): the host must be a registered host of a
 * realm the caller belongs to, else `not_found` — one answer for "not a host", "not verified" and
 * "not yours" (no open redirect, no existence leak).
 */
export async function authorizeRealmHost(
  a: AuthData,
  req: AuthorizeRequest,
  deps: RealmHostDeps = liveRealmHostDeps,
): Promise<AuthorizeResponse> {
  const sessionId = sessionIdOf(a);
  if (!sessionId || a.actingFor)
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
  const realm = host ? await deps.realmOf(host) : null;
  if (!host || !realm || !(await deps.belongs(a.userID, realm)))
    throw coded.notFound("identity_address_not_found", "address not found");
  // A sign-in that already idled out on this realm's host signs in again (realm-policy.ts).
  if (realm.kind !== "academy" && (await parentIdleFor(realm.kind, realm.id, sessionId)))
    throw coded.failedPrecondition(
      "identity_sign_in_again_to_open",
      "sign in again to open this academy's address",
    );
  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await db.exec`
    INSERT INTO custom_host_codes (code_hash, session_id, tenant_id, realm_kind, realm_id, host, code_challenge, expires_at)
    VALUES (${sha256url(code)}, ${sessionId}, ${realm.tenantId}, ${realm.kind}, ${realm.id}, ${host},
      ${req.codeChallenge}, ${expiresAt})`;
  // Housekeeping: expired codes are useless; keep the table small.
  await db.exec`DELETE FROM custom_host_codes WHERE expires_at < now() - interval '1 hour'`;
  return { code, expiresAt: expiresAt.toISOString() };
}

/** `POST /identity/custom-host/authorize` — a one-time code for a realm host (old path). */
export const authorizeCustomHost = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/custom-host/authorize",
    sensitive: true,
  },
  async (req: AuthorizeRequest): Promise<AuthorizeResponse> =>
    guard(async () => authorizeRealmHost(caller(), req)),
);

/** `POST /identity/realm-host/authorize` — the same, under the realm name. */
export const authorizeRealmHostCode = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/realm-host/authorize",
    sensitive: true,
  },
  async (req: AuthorizeRequest): Promise<AuthorizeResponse> =>
    guard(async () => authorizeRealmHost(caller(), req)),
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
 * Exchange a one-time code for the host's own session. The code is burnt on the first attempt,
 * right or wrong. The host must still be the same realm's, and the person must still belong to
 * it; the new session is a child of the auth-host session (same user, expiry and second factor)
 * and names its realm.
 */
export async function exchangeRealmHostCode(
  req: ExchangeRequest,
  deps: RealmHostDeps = liveRealmHostDeps,
): Promise<ExchangeResponse> {
  const refused = () =>
    coded.permissionDenied(
      "identity_sign_in_link_expired_sign",
      "sign-in link expired; sign in again",
    );
  const used = await db.queryRow<{
    session_id: string;
    tenant_id: string | null;
    realm_kind: HostRealmKind;
    realm_id: string | null;
    host: string;
    code_challenge: string;
  }>`
    UPDATE custom_host_codes SET used_at = now()
    WHERE code_hash = ${sha256url(req.code ?? "")} AND used_at IS NULL AND expires_at > now()
    RETURNING session_id, tenant_id, realm_kind, realm_id, host, code_challenge`;
  if (
    !used ||
    !used.realm_id ||
    used.host !== cleanHost(req.host) ||
    !pkceMatches(req.codeVerifier ?? "", used.code_challenge)
  )
    throw refused();
  // The host may have been removed (or moved to another realm) in the last 60 s.
  const now = await deps.realmOf(used.host);
  if (!now || now.kind !== used.realm_kind || now.id !== used.realm_id) throw refused();
  const tenantId = now.kind === "academy" ? now.tenantId : null;
  const token = randomBytes(24).toString("base64url");
  // ACA-2769: no sign-in hook runs on this insert, so an account closed since the code was minted
  // (deletion asked, erased, merged away; account-deleted-check.ts) gets no session, even when its
  // parent session survived a race with the deletion's delete.
  const row = await db.queryRow<{ expiresAt: Date; userId: string }>`
    INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent",
      "userId", "activeTenantId", "secondFactor", "customHost", "parentSessionId",
      "realmKind", "realmId", "lastActiveAt", "signInMethod", "providerMfa")
    SELECT ${uuidv7()}, p."expiresAt", ${token}, p."createdAt", now(), NULL, 'academorix-custom-host',
      p."userId", ${tenantId}, p."secondFactor", ${used.host}, p.id,
      ${now.kind}, ${now.id}, now(), p."signInMethod", p."providerMfa"
    FROM "session" p JOIN "user" u ON u.id = p."userId"
    WHERE p.id = ${used.session_id} AND p."expiresAt" > now() AND p."impersonationId" IS NULL
      AND u."deletion_requested_at" IS NULL AND u."erased_at" IS NULL AND u.merged_into IS NULL
    RETURNING "expiresAt", "userId"`;
  if (!row) throw refused();
  // Membership may have ended since authorize.
  if (!(await deps.belongs(toPublicId("user", row.userId), now))) {
    await db.exec`DELETE FROM "session" WHERE token = ${token}`;
    throw refused();
  }
  // A child session runs no sign-in hook, so the guest rule is asked here (auth realm r3): a role
  // that became forbidden since the parent's sign-in isn't carried onto the realm's host. Refused,
  // and refused too when the rule can't be read.
  let organization: string | null;
  try {
    organization = await deps.guestRoleIn(row.userId);
  } catch (e) {
    await db.exec`DELETE FROM "session" WHERE token = ${token}`;
    throw e;
  }
  if (organization !== null) {
    await db.exec`DELETE FROM "session" WHERE token = ${token}`;
    await recordSecurityEvent({
      action: "sign_in.refused",
      actorId: toPublicId("user", row.userId),
      realm: { kind: now.kind, id: now.id },
      details: { reason: "organization_guest_role", route: "realm-host.exchange" },
    });
    throw coded.permissionDenied(
      "identity_guest_role_refused",
      guestRoleRefusalMessage(organization),
    );
  }
  return { token, expiresAt: new Date(row.expiresAt).toISOString() };
}

/**
 * `POST /identity/custom-host/exchange` — public on purpose: the custom host's Worker has no
 * session yet. Rate-limited per address.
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
      return exchangeRealmHostCode(req);
    }),
);

/** `POST /identity/realm-host/exchange` — the same, under the realm name. */
export const exchangeRealmHostCodeApi = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/identity/realm-host/exchange",
    sensitive: true,
  },
  async (req: ExchangeRequest): Promise<ExchangeResponse> =>
    guard(async () => {
      await hitIp(signupAttempts, EXCHANGE_LIMIT);
      return exchangeRealmHostCode(req);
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

/**
 * An organization's or authority's host was removed or lost its verification (tenancy
 * `realm-host-removed`): every session signed in on it ends, and its pending codes go.
 */
export async function onRealmHostRemoved(e: { realmKind: string; realmId: string; host: string }) {
  await recordSecurityEvent({
    action: "realm_host.session_ended",
    realm: { kind: e.realmKind, id: e.realmId },
  });
  await db.exec`
    DELETE FROM "session"
    WHERE "customHost" = ${e.host} AND "realmKind" = ${e.realmKind} AND "realmId" = ${e.realmId}`;
  await db.exec`
    DELETE FROM custom_host_codes
    WHERE host = ${e.host} AND realm_kind = ${e.realmKind} AND realm_id = ${e.realmId}`;
  // Desktop-app sessions signed in from that host go too, as for an academy domain.
  await db.exec`DELETE FROM "session" WHERE "customHost" = ${e.host} AND "client" = 'desktop'`;
  await db.exec`DELETE FROM desktop_sign_in_codes WHERE custom_host = ${e.host}`;
}

export const _realmHostRemoved = new Subscription(realmHostRemoved, "identity-realm-host-removed", {
  handler: onRealmHostRemoved,
});
