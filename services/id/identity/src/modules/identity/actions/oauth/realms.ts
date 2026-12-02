import { toPublicId } from "@academorix/db";
import type { SignInPolicy } from "@academorix/domain";
import { tenancy } from "~encore/clients";

import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { db } from "../../../../database/database";
import { academyRealmPolicy, realmPolicyOf } from "../../services/realm-policy.service";
import type { OAuthRealm, OAuthSessionFacts, OAuthSsoConnection } from "./realm-rules";

/*
 * The facts the SSO-aware rules judge (ACA-2715, realm-rules.ts), read fresh for each consent and
 * each use of a grant. The academy is always the grant's (the session's at consent), never a
 * request's (AGENTS.md rule 10).
 *
 *   the academy        its sign-in policy once it opted in (`academyRealmPolicy`, read through the
 *                      Settings Service and held to the platform floor; 30 s cache) and its single
 *                      sign-on connection when configured
 *   its organization   only when the organization connected enterprise single sign-on (SAML or
 *                      OIDC) and the person is one of its members or their address is on one of its
 *                      verified domains: its policy (`realmPolicyOf`, held to the floor; 30 s cache)
 *                      and the connection
 *
 * Any read that fails throws: the callers refuse (`identity_oauth_policy_unavailable` at consent,
 * `policy_unavailable` on use), never open.
 */

/** What the rules read, behind one object so tests can stand in for one of them. */
export const realmDeps = {
  /**
   * The academy's own policy, or null while it keeps its older settings (not opted in); throws when
   * it can't be read at all (never "not opted in" by an outage).
   */
  academyPolicy: (tenantId: string): Promise<SignInPolicy | null> =>
    academyRealmPolicy(tenantId, true),
  /** The organization (`acc_…`) the academy belongs to, from tenancy's registry. */
  accountOf: async (tenantId: string): Promise<string | null> =>
    (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0]?.accountId ?? null,
  /** The person's role in that organization, or null (`usr_…`). */
  organizationRole: async (accountId: string, userId: string): Promise<string | null> =>
    (await tenancy.organizationRoleOf({ accountId, userId })).role,
  /** The organization's policy, held to the platform floor (throws when tenancy can't answer). */
  organizationPolicy: (accountId: string): Promise<SignInPolicy> =>
    realmPolicyOf("organization", accountId),
  /** A realm's configured single sign-on connection (identity's own rows). */
  connection: (kind: "academy" | "organization", realmId: string) => ssoConnectionOf(kind, realmId),
};

interface ConnectionRow {
  id: string;
  label: string;
  protocol: string;
  domains: string[] | null;
}

/** A realm's configured single sign-on connection with its verified domains, or null. */
export async function ssoConnectionOf(
  kind: "academy" | "organization",
  realmId: string,
): Promise<OAuthSsoConnection | null> {
  const r = await db.queryRow<ConnectionRow>`
    SELECT c.id, c.label, c.protocol,
           array_remove(array_agg(d.domain) FILTER (WHERE d.status = 'verified'), NULL) AS domains
    FROM sso_connections c LEFT JOIN sso_domains d ON d.connection_id = c.id
    WHERE c.realm_kind = ${kind} AND c.realm_id = ${realmId} AND c.status = 'configured'
    GROUP BY c.id, c.label, c.protocol
    LIMIT 1`;
  if (!r) return null;
  return {
    id: toPublicId("ssoConnection", r.id),
    label: r.label,
    protocol: r.protocol,
    domains: r.domains ?? [],
  };
}

/** The person's sign-in address (lower case), or null. */
export async function emailOf(userUuid: string): Promise<string | null> {
  const r = await db.queryRow<{ email: string | null }>`
    SELECT email FROM "user" WHERE id = ${userUuid}`;
  return r?.email ? r.email.toLowerCase() : null;
}

const domainOf = (email: string | null) =>
  email && email.lastIndexOf("@") > 0 ? email.slice(email.lastIndexOf("@") + 1) : null;

/** The realms that govern the person's grants in one academy (see the file comment). Throws. */
export async function governingRealms(
  user: { uuid: string; publicId: string; email: string | null },
  tenantId: string,
): Promise<OAuthRealm[]> {
  const [policy, connection, accountId] = await Promise.all([
    realmDeps.academyPolicy(tenantId),
    realmDeps.connection("academy", tenantId),
    realmDeps.accountOf(tenantId),
  ]);
  const realms: OAuthRealm[] = [{ kind: "academy", id: tenantId, policy, connection }];
  if (!accountId) return realms;
  const orgConnection = await realmDeps.connection("organization", accountId);
  if (!orgConnection) return realms;
  const domain = domainOf(user.email);
  const onDomain = domain !== null && orgConnection.domains.includes(domain);
  const member = onDomain || (await realmDeps.organizationRole(accountId, user.publicId)) !== null;
  if (!member) return realms;
  realms.push({
    kind: "organization",
    id: accountId,
    policy: await realmDeps.organizationPolicy(accountId),
    connection: orgConnection,
  });
  return realms;
}

interface SessionRow {
  createdAt: Date | null;
  lastActiveAt: Date | null;
  signInMethod: string | null;
  secondFactor: string | null;
  secondFactorAt: Date | null;
  providerMfa: boolean | null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** The session row's facts (the person's own session only), or null when it is gone. */
export async function sessionFactsOf(
  sessionId: string,
  userUuid: string,
): Promise<OAuthSessionFacts | null> {
  const r = await db.queryRow<SessionRow>`
    SELECT "createdAt", "lastActiveAt", "signInMethod", "secondFactor", "secondFactorAt", "providerMfa"
    FROM "session" WHERE id = ${sessionId} AND "userId" = ${userUuid}`;
  if (!r) return null;
  return {
    createdAt: iso(r.createdAt),
    lastActiveAt: iso(r.lastActiveAt),
    signInMethod: r.signInMethod,
    secondFactor: r.secondFactor,
    secondFactorAt: iso(r.secondFactorAt),
    providerMfa: r.providerMfa === true,
  };
}

/**
 * Where the browser signs in through a realm's identity provider and comes back to the sign-in
 * host (`/public/sso/start`, sso.ts: the return host must be a platform host or the realm's own).
 * The consent page keeps the request in its sign-in note and opens it again after the hand-off.
 */
export function ssoStartUrl(connection: OAuthSsoConnection): string {
  const env = envConfig();
  const start = new URL(`${env.apiBaseUrl.replace(/\/+$/, "")}/public/sso/start`);
  start.searchParams.set("connection", connection.id);
  start.searchParams.set("return", new URL(env.authUrl).host);
  return start.toString();
}
