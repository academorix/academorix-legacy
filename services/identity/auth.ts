import { isWithin } from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import { isLtreePath, toPublicId, tryFromPublicId } from "@academorix/db";
import { APIError, Gateway, type Header } from "encore.dev/api";
import { authHandler } from "encore.dev/auth";
import log from "encore.dev/log";
import { iam, tenancy } from "~encore/clients";

import type { AuthData, AuthMethod } from "../lib/auth-data";
import { toIamGrants } from "../lib/grants";
import { getAuth } from "./better-auth";
import { verifyAccessJwt } from "./jwks";
import { membershipOf } from "./membership-store";
import { sessionMaxAgeHoursFor } from "./security-settings";

/*
 * The one authHandler. A session cookie, a bearer session token or a JWKS-verified JWT
 * becomes AuthData. The tenant is the session's `activeTenantId` (or the JWT's claim) and is
 * re-checked against an active membership; grants come from iam (cached per user × tenant),
 * and whether the academy is read-only (trial ended, no plan) from tenancy.
 * The only client header read besides credentials is X-Scope-Path, kept only inside a grant.
 */

export interface AuthParams {
  authorization?: Header<"Authorization">;
  cookie?: Header<"Cookie">;
  scopePath?: Header<"X-Scope-Path">;
}

interface Identified {
  method: AuthMethod;
  userUuid: string;
  name: string;
  personID: string | null;
  sessionID: string | null;
  activeTenantId: string | null;
}

const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function identify(p: AuthParams): Promise<Identified | null> {
  const bearer = p.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (bearer && JWT.test(bearer)) {
    const claims = await verifyAccessJwt(bearer);
    if (!claims) return null;
    return {
      method: "jwt",
      userUuid: claims.sub,
      name: claims.name ?? "",
      personID: claims.personId ?? null,
      // The session the JWT was minted from (claim `sid`). Only identity's switch-tenant writes
      // through it, and it re-checks that the session is still live first.
      sessionID: typeof claims.sid === "string" ? claims.sid : null,
      activeTenantId: claims.activeTenantId ?? null,
    };
  }
  const headers = new Headers();
  if (bearer) headers.set("authorization", `Bearer ${bearer}`);
  else if (p.cookie) headers.set("cookie", p.cookie);
  else return null;
  const s = await getAuth().api.getSession({ headers });
  if (!s) return null;
  const user = s.user as typeof s.user & { personId?: string | null };
  const session = s.session as typeof s.session & { activeTenantId?: string | null };
  // An academy may shorten the session lifetime (spec 044, 5.8): the member's strictest
  // `security.session.maxAgeHours` decides, counted from the session's creation.
  if (await sessionTooOld(user.id, session.createdAt)) return null;
  return {
    method: bearer ? "bearer" : "session_cookie",
    userUuid: user.id,
    name: user.name,
    personID: user.personId ?? null,
    sessionID: session.id,
    activeTenantId: session.activeTenantId ?? null,
  };
}

/** Whether a session created at `createdAt` outlived the member's strictest lifetime. */
export async function sessionTooOld(userUuid: string, createdAt: Date | string, now = Date.now()) {
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return false;
  const hours = await sessionMaxAgeHoursFor(userUuid);
  return now - created > hours * 3_600_000;
}

/** Build AuthData for a known user (also used by switch-tenant and the dev seed). */
export async function authDataFor(id: Identified, scopeHeader: string | null): Promise<AuthData> {
  const userID = toPublicId("user", id.userUuid);
  let tenantID: string | null = null;
  if (id.activeTenantId && tryFromPublicId("tenant", id.activeTenantId)) {
    const m = await membershipOf(userID, id.activeTenantId);
    tenantID = m ? id.activeTenantId : null;
  }
  const base = {
    userID,
    displayName: id.name,
    personID: id.personID,
    method: id.method,
    sessionID: id.sessionID,
    tenantID,
  };
  if (!tenantID)
    return {
      ...base,
      activeScopePath: null,
      grants: [],
      grantedPaths: [],
      permissions: [],
      grantsVersion: 0,
    };
  const [r, plan] = await Promise.all([
    iam.resolve({ userID, tenantID }),
    tenancy.planState({ tenantId: tenantID }),
  ]);
  const activeScopePath =
    scopeHeader && isLtreePath(scopeHeader) && r.grantedPaths.some((g) => isWithin(scopeHeader, g))
      ? scopeHeader
      : null;
  const permissions = resolvePermissions(
    toIamGrants({ userID, grants: r.grants }),
    activeScopePath,
  ).list();
  return {
    ...base,
    activeScopePath,
    grants: r.grants,
    grantedPaths: r.grantedPaths,
    permissions: [...permissions],
    grantsVersion: r.version,
    // A trial that ended without a plan: writes are refused centrally (lib/read-only.ts).
    tenantReadOnly: plan.readOnly,
  };
}

/** The authHandler's body, exported for tests (which cannot send HTTP headers through clients). */
export async function resolveAuth(p: AuthParams): Promise<AuthData> {
  let id: Identified | null;
  try {
    id = await identify(p);
  } catch (e) {
    log.warn("credential check failed", { error: e instanceof Error ? e.message : String(e) });
    id = null;
  }
  if (!id) throw APIError.unauthenticated("invalid or missing credentials");
  return authDataFor(id, p.scopePath?.trim() || null);
}

export const auth = authHandler<AuthParams, AuthData>(resolveAuth);

export const gateway = new Gateway({ authHandler: auth });
