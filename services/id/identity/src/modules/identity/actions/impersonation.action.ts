import { randomBytes } from "node:crypto";

import { fromPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { support } from "~encore/clients";

import type { ActingFor } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { db } from "../../../infra/database";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { isSessionTokenPair } from "./auth-cookies";
import { membershipOf } from "../services/membership-store.service";

/*
 * Support access, identity's half (spec 046).
 *
 *   - Impersonation Sessions are ordinary Better Auth session rows that carry `impersonationId`
 *     (ims_…). They are minted ONLY here, by an internal endpoint the Support Service calls after
 *     its own grant + roster checks — Better Auth's admin plugin (and its "any admin can
 *     impersonate anyone" routes) is deliberately not enabled. The row is inserted directly, so
 *     no sign-in hook (new-device alert) fires; the grantor is told by the Support Service.
 *   - The authHandler resolves every such session through `impersonationContextCached` (≤ 3 s
 *     cache, so a revoke or expiry is refused within 5 s — criterion 2.5) and the Operator Flag
 *     through `isOperatorCached` (60 s), from the roster only — never from a tenant role (5.6).
 *   - A long-lived socket opened in such a session (site-sync, studio-sync, the Assistant chat)
 *     is re-judged by `identity.connectionLive` through `impersonationContextFresh` (no cache):
 *     once the grant is revoked or expired, the next check answers "revoked" and the socket is
 *     closed `signed_out` within 60 s (ACA-2769 g2). No end signal is pushed to the sockets.
 *   - Credential changes are refused for an impersonated session (`refuseCredentialChange`,
 *     called by the Better Auth raw route): support never changes a password, email, factor or
 *     passkey, and never deletes the account.
 */

// --- caches (in-process, per instance) ---------------------------------------------------------

const CONTEXT_TTL_MS = 3_000;
const OPERATOR_TTL_MS = 60_000;

const contextCache = new Map<string, { at: number; value: ImpersonationContext }>();
const operatorCache = new Map<string, { at: number; value: boolean }>();

export interface ImpersonationContext {
  active: boolean;
  memberUserId: string | null;
  tenantId: string | null;
  actingFor: ActingFor | null;
}

/**
 * The Support Service's view of an impersonation id, through this instance's ≤ 3 s cache (the
 * authHandler's read on every HTTP request); an unreachable service fails closed.
 */
export async function impersonationContextCached(id: string): Promise<ImpersonationContext> {
  const hit = contextCache.get(id);
  if (hit && Date.now() - hit.at < CONTEXT_TTL_MS) return hit.value;
  return impersonationContextFresh(id);
}

/**
 * The Support Service's view of an impersonation id, read now (no cache read): the grant's status
 * and expiry as support judges them at this moment, whichever instance ended it. An unreachable
 * service fails closed (inactive), exactly as the cached read does. The answer refreshes this
 * instance's cache. Used by `identity.connectionLive` for an acting-for socket (ACA-2769 g2), so
 * an ended grant is never trusted on another read's 3 s.
 *
 * @param id - The Impersonation Session id (`ims_…`).
 * @returns The context; `active: false` once the grant ended or support could not answer.
 */
export async function impersonationContextFresh(id: string): Promise<ImpersonationContext> {
  let value: ImpersonationContext;
  try {
    value = await support.impersonationContext({ impersonationId: id });
  } catch (e) {
    warn("support access context unavailable; refusing the session", {
      error: e instanceof Error ? e.message : String(e),
    });
    value = { active: false, memberUserId: null, tenantId: null, actingFor: null };
  }
  contextCache.set(id, { at: Date.now(), value });
  if (contextCache.size > 5_000) contextCache.clear();
  return value;
}

/** Whether a user is on the operator roster (Operator Flag). Unreachable roster ⇒ not an operator. */
export async function isOperatorCached(userID: string): Promise<boolean> {
  const hit = operatorCache.get(userID);
  if (hit && Date.now() - hit.at < OPERATOR_TTL_MS) return hit.value;
  let value = false;
  try {
    value = (await support.isOperator({ userId: userID })).operator;
  } catch (e) {
    warn("operator roster unavailable; treating the caller as a member", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  operatorCache.set(userID, { at: Date.now(), value });
  if (operatorCache.size > 50_000) operatorCache.clear();
  return value;
}

/** Drop cached state (tests, and the moment a session is ended from this instance). */
export function forgetSupportCaches(): void {
  contextCache.clear();
  operatorCache.clear();
}

// --- internal endpoints (called by services/platform/support) -----------------------------------------

interface ImpersonateRequest {
  /** The Impersonated Member (`usr_…`). */
  userId: string;
  /** The academy for an `academy` grant; null for `account`. */
  tenantId: string | null;
  /** The Support Service's session id (`ims_…`). */
  impersonationId: string;
  /** The grant's expiry: the session never outlives it. */
  expiresAt: string;
}

/** Mint a bearer session for the Impersonated Member, carrying the impersonation id. */
export const impersonate = api(
  { expose: false, method: "POST", path: "/internal/identity/impersonate", sensitive: true },
  async (req: ImpersonateRequest): Promise<{ token: string }> =>
    guard(async () => {
      const userUuid = fromPublicId("user", req.userId);
      const user = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE id = ${userUuid}`;
      if (!user) throw coded.notFound("identity_member_not_found", "member not found");
      if (req.tenantId && !(await membershipOf(req.userId, req.tenantId)))
        throw coded.failedPrecondition(
          "identity_member_no_longer_belongs",
          "the member no longer belongs to this academy",
        );
      const expiresAt = new Date(req.expiresAt);
      if (!(expiresAt.getTime() > Date.now()))
        throw coded.failedPrecondition(
          "identity_support_access_has_expired",
          "support access has expired",
        );
      const token = randomBytes(24).toString("base64url");
      const now = new Date();
      await db.exec`
        INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent", "userId", "activeTenantId", "impersonationId")
        VALUES (${uuidv7()}, ${expiresAt}, ${token}, ${now}, ${now}, NULL, 'academorix-support-access', ${userUuid}, ${req.tenantId}, ${req.impersonationId})`;
      return { token };
    }),
);

/** End Impersonation Sessions: their Better Auth sessions are deleted (exit, revoke, expiry). */
export const endImpersonation = api(
  { expose: false, method: "POST", path: "/internal/identity/end-impersonation" },
  async (req: { impersonationIds: string[] }): Promise<{ ended: number }> =>
    guard(async () => {
      const ids = req.impersonationIds.slice(0, 500);
      if (ids.length === 0) return { ended: 0 };
      const rows = await db.rawQueryAll<{ id: string }>(
        `DELETE FROM "session" WHERE "impersonationId" = ANY($1::text[]) RETURNING id`,
        ids,
      );
      for (const id of ids) contextCache.delete(id);
      return { ended: rows.length };
    }),
);

export interface SupportContactWire {
  userId: string;
  name: string;
  email: string;
  locale: string | null;
}

/**
 * The name and address of the given users, for the Support Service's notices to a Grantor and the
 * copy of a ticket to its sender. Internal only; never stored by the caller.
 */
export const supportContacts = api(
  { expose: false, method: "POST", path: "/internal/identity/support-contacts", sensitive: true },
  async (req: { userIds: string[] }): Promise<{ contacts: SupportContactWire[] }> =>
    guard(async () => {
      const ids = [...new Set(req.userIds)]
        .slice(0, 100)
        .map((id) => tryFromPublicId("user", id))
        .filter((id): id is string => !!id);
      if (ids.length === 0) return { contacts: [] };
      const rows = await db.rawQueryAll<{
        id: string;
        name: string;
        email: string;
        locale: string | null;
      }>(`SELECT id, name, email, locale FROM "user" WHERE id = ANY($1::text[])`, ids);
      return {
        contacts: rows.map((r) => ({
          userId: toPublicId("user", r.id),
          name: r.name,
          email: r.email,
          locale: r.locale ?? null,
        })),
      };
    }),
);

/** Whether a user is an active member of an academy, and their display name. */
export const memberCheck = api(
  { expose: false, method: "POST", path: "/internal/identity/member-check" },
  async (req: {
    userId: string;
    tenantId: string;
  }): Promise<{ member: boolean; name: string | null }> =>
    guard(async () => {
      const uuid = tryFromPublicId("user", req.userId);
      if (!uuid || !tryFromPublicId("tenant", req.tenantId)) return { member: false, name: null };
      const m = await membershipOf(req.userId, req.tenantId);
      if (!m) return { member: false, name: null };
      const u = await db.queryRow<{ name: string }>`SELECT name FROM "user" WHERE id = ${uuid}`;
      return { member: true, name: u?.name ?? null };
    }),
);

// --- credential changes are never made under support access -----------------------------------

/** What a credential change answers inside an Impersonation Session. */
export const CREDENTIAL_REFUSAL = "Credentials can't be changed under support access";

/** Better Auth routes that change a credential or the account itself. */
const CREDENTIAL_PATHS = [
  /\/change-password$/,
  /\/set-password$/,
  /\/change-email$/,
  /\/update-user$/,
  /\/delete-user$/,
  /\/revoke-sessions?$/,
  /\/revoke-other-sessions$/,
  /\/two-factor\//,
  /\/passkey\//,
  /\/link-social$/,
  /\/unlink-account$/,
  /\/token$/,
];

/** Whether a Better Auth route changes credentials (or mints a JWT from the session). */
export function isCredentialRoute(path: string): boolean {
  const p = path.split("?")[0] ?? "";
  return CREDENTIAL_PATHS.some((re) => re.test(p));
}

/** True when the request's session token belongs to an Impersonation Session. */
export async function isImpersonatedRequest(headers: {
  authorization?: string | string[];
  cookie?: string | string[];
}): Promise<boolean> {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const bearer = one(headers.authorization)
    ?.match(/^Bearer\s+(.+)$/i)?.[1]
    ?.trim();
  const cookie = one(headers.cookie);
  // This environment's session cookie only (ACA-2766: staging's names have their own prefix, and
  // the browser also sends staging production's domain-wide cookie, which is never its session).
  const prefix = envConfig().cookiePrefix;
  const token =
    bearer ??
    cookie
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => isSessionTokenPair(c, prefix))
      ?.split("=")[1];
  if (!token) return false;
  // Signed cookie values are "<token>.<signature>": the token is the part before the dot.
  const raw = decodeURIComponent(token).split(".")[0] ?? "";
  if (!raw) return false;
  const row = await db.queryRow<{ id: string | null }>`
    SELECT "impersonationId" AS id FROM "session" WHERE token = ${raw}`;
  return !!row?.id;
}
