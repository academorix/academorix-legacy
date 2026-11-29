import { fromPublicId, tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";

import type { AuthData } from "../../../lib/auth-data";
import { caller } from "../../../lib/authz";
import { envConfig } from "../../../lib/env-config";
import { coded, guard } from "../../../lib/errors";
import { audienceMatches } from "../../../insights/assistant/security/deputy-rules";
import { clientView, type OAuthClientView } from "./authorize";
import { oauthIssuer } from "./config";
import { verifyAccessToken } from "./keys";
import type { GrantRefusal } from "./rules";
import { auditGrant, grantStanding, oauthDeps, publicUserId } from "./standing";
import {
  getGrant,
  getToken,
  grantsOfUser,
  liveGrantIds,
  purgeEnded,
  revokeGrant,
  type GrantRecord,
} from "./store";

/*
 * Grants after the consent (ACA-2714):
 *
 *   GET    /identity/oauth/grants       the person's own connected apps (across their academies)
 *   DELETE /identity/oauth/grants/:id   revoke one of their own: the grant and every token at once
 *
 * and the internal side the MCP server (ACA-2725) and the grant lifecycle (ACA-2715) call:
 *
 *   oauthIntrospect    an access token for one resource -> the person, the academy, the grant, its
 *                      scopes and the member's AuthData for that academy; or why not (inactive)
 *   revokeOAuthGrants  every live grant of a person (in one academy or all), for a removal,
 *                      a SCIM disable or an erasure
 *
 * Another person's grant is not_found, whichever academy it is in.
 */

export interface OAuthGrantWire {
  id: string;
  client: OAuthClientView | null;
  academy: { id: string; name: string | null };
  scopes: string[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

async function wire(g: GrantRecord): Promise<OAuthGrantWire> {
  return {
    id: g.id,
    client: await clientView(g.clientId),
    academy: { id: g.tenantId, name: await oauthDeps.tenantName(g.tenantId).catch(() => null) },
    scopes: [...g.scopes],
    createdAt: g.createdAt.toISOString(),
    expiresAt: g.expiresAt.toISOString(),
    lastUsedAt: g.lastUsedAt ? g.lastUsedAt.toISOString() : null,
  };
}

function ownCaller(): AuthData {
  const a = caller();
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  if (a.method === "api_key")
    throw coded.permissionDenied("api_key_not_allowed", "not available with an API key");
  return a;
}

export const oauthGrants = api(
  { expose: true, auth: true, method: "GET", path: "/identity/oauth/grants" },
  async (): Promise<{ grants: OAuthGrantWire[] }> =>
    guard(async () => {
      const a = ownCaller();
      const rows = await grantsOfUser(fromPublicId("user", a.userID), new Date());
      return { grants: await Promise.all(rows.map(wire)) };
    }),
);

/** The person revokes their own grant; any other id is not_found. */
export async function revokeOwnGrant(
  a: AuthData,
  id: string,
  now = new Date(),
): Promise<OAuthGrantWire> {
  const g = await revokeGrant(id, fromPublicId("user", a.userID), "revoked_by_person", now);
  if (!g) {
    const existing = await getGrant(id);
    // Already revoked by its own person: the same answer again (idempotent), never another's.
    if (existing && existing.userId === fromPublicId("user", a.userID)) return wire(existing);
    throw coded.notFound("identity_oauth_grant_not_found", "not found");
  }
  await auditGrant(a, g, "oauth.grant_revoked", [
    { field: "reason", after: "revoked_by_person", class: "internal" },
  ]);
  return wire(g);
}

export const revokeOAuthGrant = api(
  { expose: true, auth: true, method: "DELETE", path: "/identity/oauth/grants/:id" },
  async (req: { id: string }): Promise<{ grant: OAuthGrantWire }> =>
    guard(async () => ({ grant: await revokeOwnGrant(ownCaller(), req.id) })),
);

// --- the resource server's side --------------------------------------------------------------

export type IntrospectRefusal = GrantRefusal | "invalid_token" | "wrong_audience" | "token_revoked";

export interface OAuthIntrospection {
  active: boolean;
  /** Why not, when inactive. */
  refusal: IntrospectRefusal | null;
  userId: string | null;
  tenantId: string | null;
  grantId: string | null;
  clientId: string | null;
  scopes: string[];
  expiresAt: string | null;
  /** The member's AuthData for the grant's academy (no session, no second factor), when active. */
  authData: AuthData | null;
}

const inactive = (refusal: IntrospectRefusal): OAuthIntrospection => ({
  active: false,
  refusal,
  userId: null,
  tenantId: null,
  grantId: null,
  clientId: null,
  scopes: [],
  expiresAt: null,
  authData: null,
});

/**
 * Whether an access token may be used at `resource` now. Signature, issuer, type and expiry; the
 * audience equals the resource exactly (RFC 8707: a token for another resource, or one naming two,
 * is refused); the token was not revoked; its grant is live for its own academy (standing.ts). The
 * academy comes from the grant, never from the request. The scopes answered are the overlap of the
 * four layers (ACA-2716): the token's and grant's scopes within what is in force for the member now.
 */
export async function introspectToken(
  token: string,
  resource: string,
  now = new Date(),
): Promise<OAuthIntrospection> {
  const claims = await verifyAccessToken(token, oauthIssuer(envConfig()));
  if (!claims) return inactive("invalid_token");
  if (!audienceMatches(claims.aud, resource, { loopback: true })) return inactive("wrong_audience");
  const row = await getToken(claims.jti);
  if (!row || row.kind !== "access" || row.grantId !== claims.gid) return inactive("invalid_token");
  if (row.revokedAt !== null || row.expiresAt.getTime() <= now.getTime())
    return inactive("token_revoked");
  const grant = await getGrant(claims.gid);
  if (grant && grant.tenantId !== claims.tid) return inactive("wrong_academy");
  const standing = await grantStanding(grant, now);
  if (!grant || !standing.ok) return inactive(standing.ok ? "consent_missing" : standing.refusal);
  // Layer 4 within layers 1 to 3 (ACA-2716): the token's scopes, held by the grant, that are in
  // force for the member now. Unreadable layers leave none in force, never more.
  const inEffect = new Set(await oauthDeps.scopesInEffect(standing.a).catch(() => []));
  return {
    active: true,
    refusal: null,
    userId: publicUserId(grant.userId),
    tenantId: grant.tenantId,
    grantId: grant.id,
    clientId: grant.clientId,
    scopes: claims.scope
      .split(" ")
      .filter((s) => s !== "" && grant.scopes.includes(s) && inEffect.has(s)),
    expiresAt: new Date(claims.exp * 1000).toISOString(),
    authData: standing.a,
  };
}

export const oauthIntrospect = api(
  { expose: false, auth: false, method: "POST", path: "/internal/identity/oauth/introspect" },
  async (req: { token: string; resource: string }): Promise<OAuthIntrospection> =>
    guard(() => introspectToken(req.token ?? "", req.resource ?? "")),
);

/**
 * Internal: revokes every live grant of a person, in one academy or (no tenantId) in all, each
 * audited as the system. For a removal from an academy, a SCIM disable or an account erasure.
 */
export const revokeOAuthGrants = api(
  { expose: false, auth: false, method: "POST", path: "/internal/identity/oauth/revoke-grants" },
  async (req: {
    userId: string;
    tenantId?: string;
    reason: string;
  }): Promise<{ revoked: number }> =>
    guard(async () => {
      if (
        !tryFromPublicId("user", req.userId) ||
        (req.tenantId && !tryFromPublicId("tenant", req.tenantId))
      )
        throw coded.invalidArgument(
          "identity_tenantid_and_userid_must_be_public_ids",
          "ids must be public ids",
        );
      const reason = /^[a-z_]{3,40}$/.test(req.reason) ? req.reason : "revoked_by_system";
      const now = new Date();
      let revoked = 0;
      for (const id of await liveGrantIds(fromPublicId("user", req.userId), req.tenantId ?? null)) {
        const g = await revokeGrant(id, null, reason, now);
        if (!g) continue;
        revoked++;
        await auditGrant(null, g, "oauth.grant_revoked", [
          { field: "reason", after: reason, class: "internal" },
        ]);
      }
      return { revoked };
    }),
);

// --- housekeeping ---------------------------------------------------------------------------------

export const purgeOAuth = api(
  { expose: false, method: "POST", path: "/internal/identity/oauth/purge" },
  async (): Promise<{ codes: number; tokens: number; grants: number; clients: number }> =>
    purgeEnded(new Date()),
);

/** Daily: what ended 30 days ago, and registered clients unused for 30 days with no grant. */
export const _purgeOAuthDaily = new CronJob("identity-oauth-purge", {
  title: "Delete ended OAuth codes, tokens and grants, and unused registered clients",
  schedule: "27 3 * * *",
  endpoint: purgeOAuth,
});
