import { createHash, randomBytes, X509Certificate } from "node:crypto";

import { keyringFrom, type Keyring } from "@academorix/backend-kit/token-crypto";
import {
  AUTHORITY_ROLES,
  groupRoleProblem,
  domainLapseAge,
  isAuthorityRole,
  lapsedDomainAllows,
  parseAuthorityReach,
  STEP_UP_POLICY_FLAG,
  type AuthorityRole,
  type OrgReach,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import type * as NodeSaml from "@node-saml/node-saml";
import type { CacheProvider, Profile, SAML } from "@node-saml/node-saml";
import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import type { Transaction } from "encore.dev/storage/sqldb";
import { error as logError, warn } from "encore.dev/log";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { config, identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authorityCaller, requirePermission, tenantCaller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { lazyRequire } from "#lib/lazy-require";
import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import { readAppSecret } from "#lib/secrets";
import { requireStepUpFor, type StepUpPolicyReaders } from "#lib/step-up-policy";
import { assertPublicHost, systemResolverTxt } from "../functions/sso-dns.function";
import {
  ssoAdminGroups,
  ssoAdminMappingDirectory,
  ssoDirectoryConfirmed,
  ssoPrivilegedMappingChanges,
  ssoPrivilegedSave,
  ssoTrustChanges,
  ssoUnconfirmedMemberships,
  type SsoDirectoryConfirmation,
  type SsoGroupMapping,
  type SsoTrust,
} from "../functions/sso-privileged-mapping.function";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { isOperatorCached } from "../../identity/actions/impersonation.action";
import { accountHasFactor } from "../../identity/actions/member-factor-guard";
import { claimStepUpProofFor } from "../../step_up/actions/step-up-claim.action";
import { activeMembershipsOf } from "../../identity/services/membership-store.service";
import { requireOrgPermission } from "../../org/functions/org-guard.function";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { revokeTokensBefore } from "../../identity/actions/token-revocation";
import { academySignInPolicy } from "../../sign_in/services/sign-in-policy.service";
import {
  assertDomainChangeHeld,
  assertDomainChangeKeepsOwners,
  DomainTakenDuringUndo,
  lapseVerdictFor,
} from "../../identity/actions/org-sso-lockout";
import {
  applyForceReauth,
  authnInstantOf,
  authTimeOf,
} from "../../identity/actions/sso-step-up-rule";
export { mintHandoff, takeHandoff } from "../services/sso-handoff.service";
import { authPage } from "../../identity/services/mailer.service";
import { ssoSecretKeyring as ssoKeyring } from "../../../infra/secrets";

/*
 * Single sign-on per realm (sign-in by realm, step d; cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md).
 *
 * An organization or an authority connects its own identity provider (SAML 2.0 or OpenID
 * Connect), proves its email domains (TXT), maps directory groups to roles, may make accounts at
 * the first sign-in (just in time) and may turn on SCIM (scim.ts).
 *
 * An academy connects one too (ACA-1463, ID-D13): its members (an active membership of THAT
 * academy) sign in through it. It maps no groups, makes no accounts and has no SCIM: roles stay
 * the academy's own (iam), so single sign-on never widens what a member can do. Managed by the
 * academy's `settings.tenant.edit` holders under /identity/academy/sso; the academy is always the
 * session's, never a parameter.
 *
 *   management (owners / admins of the organization; an authority's administrators):
 *     GET  /organizations/:id/sso, PUT …, POST …/test, POST …/domains, …/domains/verify,
 *          …/domains/remove                    (and the same under /authority/sso, tagged authority)
 *   sign-in (public):
 *     POST /public/sign-in/discover              email-first home-realm discovery
 *     GET  /public/sso/start                     to the provider (raw: a redirect)
 *     POST /public/sso/saml/acs                  the provider's SAML answer (raw)
 *     GET  /public/sso/oidc/callback             the provider's OIDC answer (raw)
 *     GET  /public/sso/saml/metadata/:id         our service-provider metadata (raw)
 *   then the answer becomes a session on the auth host through a one-time hand-off code
 *   (sso-redeem.ts, a Better Auth endpoint that sets the session cookie).
 *
 * Trust rules:
 *   - an answer is accepted only when signed (SAML: response or assertion signed by the stored
 *     certificate, audience = our entity id, InResponseTo one of our requests, once; OIDC: the
 *     issuer's JWKS, audience = client id, nonce, PKCE, state once);
 *   - the asserted email must be on one of the connection's VERIFIED domains: a provider can
 *     never sign someone in on an address its realm does not own;
 *   - a directory group gives a role only through the realm's mapping; no group, no role (an
 *     existing official or member keeps their own rows, never widened);
 *   - single sign-on never gives an organization `owner` nor an authority administrator;
 *   - setting or changing a group mapping that gives organization admin, or changing what decides
 *     who is in an admin group (provider, secret, certificate, groups claim, jit on), asks the
 *     member saving it to confirm it's them (the always-asked `privilegedRole` act, CTO 3 Dec,
 *     ACA-3565) and is counted in the save's security event; applying a saved mapping at sign-in
 *     asks nothing;
 *   - on a connection whose saved mapping gives organization admin (admin-mapped), minting or
 *     rotating the SCIM token (scim.action.ts) and adding or verifying a domain are the same
 *     always-asked act, counted in their security events (ACA-4019, CTO 3 Dec); switching SCIM off
 *     and removing a domain ask nothing. Adding or verifying a domain decides under the realm's
 *     lock, as a save does, and holds it until the domain is written (ACA-4025);
 *   - the save that FIRST makes a connection admin-mapped revokes its live SCIM token (a new one
 *     only through the mint, which then asks) and names every verified domain and that token in
 *     its `confirmDirectory`, the save the member's "Confirm it's you" covers; otherwise it is
 *     refused with the list (`identity_sso_confirm_directory`, the list in its details). Audited
 *     as counts (ACA-4025, CTO 3 Dec);
 *   - every save (the first and every later one) that maps a group to admin anew lists the
 *     directory memberships stored in those groups; the member keeps the ones they name in that
 *     save and the rest are dropped with it, or it is refused with the list (ACA-4029, ACA-4052).
 * Secrets: the OIDC client secret is sealed under `SsoSecretKeyring`, never returned or logged;
 * the SAML certificate is public material, shown by fingerprint ending.
 */

// node-saml (and the XML libraries under it) load on the first SAML sign-in, not at startup (ACA-2096).
const loadNodeSaml = lazyRequire<typeof NodeSaml>("@node-saml/node-saml");
let ring: Keyring | null = null;
function keyring(): Keyring {
  const env = appMeta().environment;
  ring ??= keyringFrom({
    value: readAppSecret(ssoKeyring),
    allowDevKey: env.cloud === "local" || env.type === "test",
    name: "SsoSecretKeyring",
  });
  return ring;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** Which account a provider's subject is: SHA-256 of connection and subject, never the raw value. */
export const subjectHashOf = (connectionId: string, subject: string) =>
  sha(`${connectionId}:${subject}`);
/** How long a provider round trip may take; a step-up reads when it started from it. */
export const STATE_TTL_MS = 10 * 60_000;

const DISCOVER_IP = {
  bucket: "sso-discover-ip",
  max: 60,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

/** Webmail domains no realm may claim. */
const PUBLIC_MAIL = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "mail.ru",
  "yandex.ru",
]);

export type SsoRealmKind = "organization" | "authority" | "academy";

/* ---------------------------------------------------------------------------- the realm */

export interface SsoRealm {
  kind: SsoRealmKind;
  /** acc_… / aut_… */
  id: string;
}

/**
 * Who saves an organization's group-to-role mapping: their organization role and reach, and the
 * academies of the organization they reach. A group never gives more (`groupRoleProblem`).
 */
interface OrgSaver {
  member: OrgReach;
  reach: readonly string[];
}

/** The academies an organization group's reach names (shape checked by parseGroupRoles). */
function orgAcademyIdsOf(reach: Record<string, unknown>): string[] | null {
  const ids = reach["academyIds"];
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : null;
}

/** An authority's administrators manage its single sign-on. */
function authorityAdmin(): { a: AuthData; realm: SsoRealm } {
  const a = authorityCaller();
  if (!a.authority.admin)
    throw coded.permissionDenied(
      "identity_sso_admin_only",
      "only the authority's administrators can do that",
    );
  return { a, realm: { kind: "authority", id: a.authority.authorityID } };
}

/** The academy's `settings.tenant.edit` holders manage its single sign-on (the session's academy). */
function academyAdmin(): { a: AuthData; realm: SsoRealm } {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", a.grantedPaths[0]?.split(".")[0] ?? null);
  return { a, realm: { kind: "academy", id: a.tenantID } };
}

/* ------------------------------------------------------------------------ connections */

export interface ConnectionRow {
  id: string;
  realm_kind: SsoRealmKind;
  realm_id: string;
  protocol: "saml" | "oidc";
  label: string;
  status: "draft" | "configured" | "failing" | "disabled";
  idp_entity_id: string | null;
  idp_sso_url: string | null;
  idp_cert_pem: string | null;
  idp_cert_fingerprint: string | null;
  idp_cert_not_after: Date | null;
  issuer: string | null;
  client_id: string | null;
  client_secret_sealed: string | null;
  client_secret_key_id: string | null;
  attribute_map: AttributeMap;
  jit: boolean;
  scim_enabled: boolean;
  last_test_at: Date | null;
  last_test_passed: boolean | null;
  last_test_steps: TestStep[] | null;
  revision: number;
}

/** Which attribute (SAML) or claim (OIDC) carries what. */
export interface AttributeMap {
  email: string;
  name: string;
  groups: string;
}

const DEFAULT_ATTRIBUTES: Record<"saml" | "oidc", AttributeMap> = {
  saml: {
    email: "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
    name: "http://schemas.microsoft.com/identity/claims/displayname",
    groups: "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups",
  },
  oidc: { email: "email", name: "name", groups: "groups" },
};

export interface GroupRoleWire {
  group: string;
  role: string;
  /** Organization: `{ academyIds: string[] | null }`. Authority: an AuthorityReach. */
  reach: Record<string, unknown>;
}

export interface TestStep {
  step: "reachable" | "certificate" | "attributes" | "groups";
  passed: boolean;
  /** A reason word, never a value. */
  reason?: string;
  /** What each mapped attribute held, as a shape (`email`, `text`, `list:2`), never a value. */
  sample?: { field: string; shape: string }[];
  mapped?: { group: string; role: string }[];
  unmapped?: string[];
}

export interface SsoConnectionWire {
  id: string;
  protocol: "saml" | "oidc";
  label: string;
  status: string;
  saml: {
    entityId: string | null;
    signInUrl: string | null;
    certificate: { fingerprintEnding: string; validTo: string; daysLeft: number } | null;
    /** What to give the provider. */
    serviceProvider: { entityId: string; acsUrl: string; metadataUrl: string };
  } | null;
  oidc: {
    issuer: string | null;
    clientId: string | null;
    /** Whether a client secret is stored (never the secret). */
    clientSecretSet: boolean;
    redirectUri: string;
  } | null;
  attributeMap: AttributeMap;
  jit: boolean;
  groupToRole: GroupRoleWire[];
  domains: { domain: string; status: string; txtName: string; txtValue: string }[];
  scim: { enabled: boolean; endpoint: string };
  lastTest: { passed: boolean; at: string; steps: TestStep[] } | null;
  revision: number;
}

/**
 * A jsonb value as stored. The writers bind JSON text as `::text::jsonb`, so Postgres stores an
 * object or array. Before ACA-2640 they bound it straight to `::jsonb`, which stores a jsonb STRING
 * that reads back as text; migration 41 turns those into values, and this still parses a string
 * where a row is read (no-op for an object, so it is safe either way).
 */
export function json<T>(v: unknown): T {
  return (typeof v === "string" ? JSON.parse(v) : v) as T;
}

/**
 * The attribute map a connection reads claims with: each saved name, or the protocol's default for a
 * name the row does not hold. A connection saved through `saveConnection` holds all three; a row that
 * kept the column's default (`'{}'`) would otherwise answer an attribute map without `email`, `name`
 * and `groups`, which no caller of the wire can decode and no claim can be read with (22d r6).
 */
function attributeMapOf(protocol: "saml" | "oidc", stored: unknown): AttributeMap {
  const defaults = DEFAULT_ATTRIBUTES[protocol];
  const named = (k: keyof AttributeMap): string => {
    const v: unknown =
      stored !== null && typeof stored === "object" ? Reflect.get(stored, k) : undefined;
    return typeof v === "string" ? v : defaults[k];
  };
  return { email: named("email"), name: named("name"), groups: named("groups") };
}

export function fixConn(r: ConnectionRow | null): ConnectionRow | null {
  return r
    ? {
        ...r,
        attribute_map: attributeMapOf(r.protocol, json<unknown>(r.attribute_map)),
        last_test_steps: json(r.last_test_steps),
      }
    : null;
}

const apiBase = () => envConfig().apiBaseUrl;
export const spEntityId = (connectionId: string) =>
  `${apiBase()}/public/sso/saml/metadata/${connectionId}`;
export const acsUrl = () => `${apiBase()}/public/sso/saml/acs`;
export const oidcRedirectUri = () => `${apiBase()}/public/sso/oidc/callback`;
export const txtNameOf = (domain: string) => `_academorix-sso.${domain}`;
export const txtValueOf = (token: string) => `academorix-sso=${token}`;

async function connectionOf(realm: SsoRealm): Promise<ConnectionRow | null> {
  return fixConn(
    await db.queryRow<ConnectionRow>`
    SELECT * FROM sso_connections WHERE realm_kind = ${realm.kind} AND realm_id = ${realm.id}`,
  );
}

async function connectionWire(row: ConnectionRow): Promise<SsoConnectionWire> {
  const id = toPublicId("ssoConnection", row.id);
  const groups = await db.queryAll<{
    group_name: string;
    role: string;
    reach: Record<string, unknown>;
  }>`
    SELECT group_name, role, reach FROM sso_group_roles WHERE connection_id = ${row.id}
    ORDER BY position, group_name`;
  const domains = await db.queryAll<{
    domain: string;
    status: string;
    verification_token: string;
    failed_checks: number;
  }>`
    SELECT domain, status, verification_token, failed_checks FROM sso_domains
    WHERE connection_id = ${row.id}
    ORDER BY domain`;
  const cert =
    row.idp_cert_fingerprint && row.idp_cert_not_after
      ? {
          fingerprintEnding: row.idp_cert_fingerprint.slice(-4).toUpperCase(),
          validTo: row.idp_cert_not_after.toISOString().slice(0, 10),
          daysLeft: Math.floor((row.idp_cert_not_after.getTime() - Date.now()) / 86_400_000),
        }
      : null;
  return {
    id,
    protocol: row.protocol,
    label: row.label,
    status: row.status,
    saml:
      row.protocol === "saml"
        ? {
            entityId: row.idp_entity_id,
            signInUrl: row.idp_sso_url,
            certificate: cert,
            serviceProvider: {
              entityId: spEntityId(id),
              acsUrl: acsUrl(),
              metadataUrl: spEntityId(id),
            },
          }
        : null,
    oidc:
      row.protocol === "oidc"
        ? {
            issuer: row.issuer,
            clientId: row.client_id,
            clientSecretSet: !!row.client_secret_sealed,
            redirectUri: oidcRedirectUri(),
          }
        : null,
    attributeMap: row.attribute_map,
    jit: row.jit,
    groupToRole: groups.map((g) => ({ group: g.group_name, role: g.role, reach: json(g.reach) })),
    domains: domains.map((d) => ({
      domain: d.domain,
      status: domainStatusWord(d),
      txtName: txtNameOf(d.domain),
      txtValue: txtValueOf(d.verification_token),
    })),
    scim: { enabled: row.scim_enabled, endpoint: `${apiBase()}/scim/v2` },
    lastTest:
      row.last_test_at && row.last_test_passed !== null
        ? {
            passed: row.last_test_passed,
            at: row.last_test_at.toISOString(),
            steps: row.last_test_steps ?? [],
          }
        : null,
    revision: row.revision,
  };
}

/* ------------------------------------------------------------------------- validation */

const HTTPS = (v: unknown, field: string): string => {
  if (typeof v !== "string" || v.length > 500)
    throw coded.invalidArgument("identity_sso_invalid", `${field}: an https address`);
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || u.hash || u.port)
      throw new Error("x");
    const h = u.hostname.toLowerCase();
    if (/^[\d.]+$/.test(h) || h.includes(":") || h === "localhost" || !h.includes("."))
      throw new Error("x");
    return u.toString().replace(/\/$/, "");
  } catch {
    throw coded.invalidArgument("identity_sso_invalid", `${field}: an https address`);
  }
};

const ATTR = /^[A-Za-z0-9_:./#-]{1,200}$/;

/** A PEM (or bare base64) X.509 certificate → its PEM, SHA-256 fingerprint and expiry. */
export function parseCertificate(input: string): {
  pem: string;
  fingerprint: string;
  notAfter: Date;
} {
  const body = (input ?? "").replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]{100,20000}$/.test(body))
    throw coded.invalidArgument(
      "identity_sso_certificate_invalid",
      "paste the provider's signing certificate",
    );
  const pem = `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`;
  let x: X509Certificate;
  try {
    x = new X509Certificate(pem);
  } catch {
    throw coded.invalidArgument(
      "identity_sso_certificate_invalid",
      "paste the provider's signing certificate",
    );
  }
  const notAfter = new Date(x.validTo);
  if (!(notAfter.getTime() > Date.now()))
    throw coded.invalidArgument("identity_sso_certificate_expired", "that certificate has expired");
  return { pem, fingerprint: x.fingerprint256.replace(/:/g, "").toLowerCase(), notAfter };
}

function parseGroupRoles(kind: SsoRealmKind, input: unknown): GroupRoleWire[] {
  if (!Array.isArray(input) || input.length > 100)
    throw coded.invalidArgument("identity_sso_invalid", "groupToRole: up to 100 mappings");
  // An academy's roles stay its own (iam): its connection maps no group.
  if (kind === "academy" && input.length)
    throw coded.invalidArgument(
      "identity_sso_academy_no_groups",
      "an academy connection signs in its members; their roles stay as the academy set them",
    );
  const seen = new Set<string>();
  return input.map((g: Partial<GroupRoleWire>) => {
    const group = typeof g.group === "string" ? g.group.trim() : "";
    if (!group || group.length > 256 || seen.has(group))
      throw coded.invalidArgument("identity_sso_invalid", "each group once, by its exact name");
    seen.add(group);
    if (kind === "organization") {
      // Single sign-on never makes an owner.
      if (g.role !== "admin" && g.role !== "viewer")
        throw coded.invalidArgument(
          "identity_sso_invalid",
          "an organization group gives admin or viewer",
        );
      const ids = (g.reach as { academyIds?: unknown } | undefined)?.academyIds ?? null;
      if (
        ids !== null &&
        (!Array.isArray(ids) ||
          !ids.every((x) => typeof x === "string" && tryFromPublicId("tenant", x)))
      )
        throw coded.invalidArgument("identity_sso_invalid", "reach: academies or every academy");
      return { group, role: g.role, reach: { academyIds: ids } };
    }
    if (!isAuthorityRole(g.role))
      throw coded.invalidArgument(
        "identity_sso_invalid",
        "an authority group gives an official's role",
      );
    const reach = parseAuthorityReach(g.reach);
    if (!reach)
      throw coded.invalidArgument("identity_sso_invalid", "reach: all, or offices or areas");
    return { group, role: g.role, reach: { ...reach } };
  });
}

interface SaveConnectionInput {
  revision: number;
  protocol: "saml" | "oidc";
  label: string;
  saml?: { entityId: string; signInUrl: string; certificate?: string };
  oidc?: { issuer: string; clientId: string; clientSecret?: string };
  attributeMap?: Partial<AttributeMap>;
  jit: boolean;
  groupToRole: GroupRoleWire[];
  /**
   * What `identity_sso_confirm_directory` listed, sent back: the first admin-mapped save names every
   * verified domain and whether the live SCIM token is revoked (ACA-4025); any save that maps a
   * group to admin anew names the stored directory memberships it keeps (ACA-4029, ACA-4052).
   */
  confirmDirectory?: SsoDirectoryConfirmation;
}

/**
 * The "Confirm it's you" readers for an identity act (as api-keys.action.ts reads them): the
 * platform flag, whether the member has a factor, and identity's own step-up ledger, in process.
 */
const stepUpReadersFor = (a: AuthData): StepUpPolicyReaders => ({
  flag: () => config.platformCapabilityFlag({ key: STEP_UP_POLICY_FLAG }),
  enrolled: async () => ({ enrolled: await accountHasFactor(fromPublicId("user", a.userID)) }),
  claim: (r) => claimStepUpProofFor(a, r),
});

/** A connection's saved group mapping (none before its first save), read inside the save's `tx`. */
async function savedGroupRoles(
  tx: Transaction,
  connectionId: string | null,
): Promise<SsoGroupMapping[]> {
  if (!connectionId) return [];
  const rows = await tx.queryAll<{ group_name: string; role: string; reach: unknown }>`
    SELECT group_name, role, reach FROM sso_group_roles WHERE connection_id = ${connectionId}`;
  return rows.map((r) => ({ group: r.group_name, role: r.role, reach: r.reach }));
}

/** The advisory-lock key of a realm's single sign-on (one per realm). */
const ssoRealmLockKey = (realm: Pick<SsoRealm, "kind" | "id">) =>
  `sso-connection:${realm.kind}:${realm.id}`;

/**
 * The realm's single sign-on lock, held to the end of `tx`: a save (`saveConnection`), a SCIM
 * token mint, a domain add or verify and every SCIM write (scim.action.ts, shared) of one realm
 * never interleave, so each decides on what is committed.
 */
export async function lockSsoRealm(tx: Transaction, realm: SsoRealm): Promise<void> {
  await tx.exec`
    SELECT pg_advisory_xact_lock(hashtextextended(${ssoRealmLockKey(realm)}, 0))`;
}

/**
 * The same lock, shared (ACA-4029): SCIM writes of one realm still run side by side, but each waits
 * for a save, mint or domain act holding it (and they for the writes), so a directory write lands
 * either wholly before a first admin mapping (and is listed by it) or wholly after (and then finds
 * its token revoked).
 */
export async function lockSsoRealmShared(
  tx: Transaction,
  realm: Pick<SsoRealm, "kind" | "id">,
): Promise<void> {
  await tx.exec`
    SELECT pg_advisory_xact_lock_shared(hashtextextended(${ssoRealmLockKey(realm)}, 0))`;
}

/**
 * What a connection has live, read inside the save's `tx` under the realm's lock (ACA-4025): its
 * verified domains (a protected lapse is still verified), whether a SCIM token works now and the
 * directory memberships stored in `adminGroups`, the groups the save maps to admin (ACA-4029).
 */
async function liveDirectoryOf(
  tx: Transaction,
  connectionId: string,
  adminGroups: readonly string[],
): Promise<{
  verifiedDomains: string[];
  scimTokenLive: boolean;
  memberships: { group: string; userId: string }[];
}> {
  const domains = await tx.queryAll<{ domain: string }>`
    SELECT domain FROM sso_domains WHERE connection_id = ${connectionId} AND status = 'verified'`;
  const scim = await tx.queryRow<{ live: boolean }>`
    SELECT (scim_enabled AND scim_token_hash IS NOT NULL) AS live FROM sso_connections
    WHERE id = ${connectionId}`;
  const members = adminGroups.length
    ? await tx.queryAll<{ group_name: string; user_id: string }>`
        SELECT group_name, user_id FROM scim_group_members
        WHERE connection_id = ${connectionId} AND group_name = ANY(${[...adminGroups]}::text[])`
    : [];
  return {
    verifiedDomains: domains.map((d) => d.domain),
    scimTokenLive: scim?.live === true,
    memberships: members.map((m) => ({ group: m.group_name, userId: m.user_id })),
  };
}

/**
 * The refusal of a first admin mapping that did not name what it inherits (ACA-4025): the list to
 * confirm rides in the details (`confirmDirectory`), to be sent back with the save.
 */
function confirmDirectoryRefusal(need: SsoDirectoryConfirmation) {
  const e = coded.failedPrecondition(
    "identity_sso_confirm_directory",
    "this admin mapping trusts the directory members listed (and, on the first one, the verified domains and the token it revokes); confirm them and save again",
  );
  return e.withDetails({ ...e.details, confirmDirectory: need });
}

/**
 * ACA-4019 (CTO 3 Dec): on an admin-mapped organization connection (a saved group gives admin),
 * minting or rotating its SCIM token and adding or verifying one of its domains decide who can land
 * in that admin group, so each is the always-asked `privilegedRole` act for the member doing it:
 * "Confirm it's you", or refused before anything is written. Call it after the permission check.
 * Answers how many admin groups the connection has (0: nothing was asked), for the act's security
 * event (a count, never a group name). An authority's groups give official roles only (its
 * administrator is never mappable) and an academy's connection maps none, so neither asks. `q` is
 * the caller's transaction when it holds the realm's lock (`lockSsoRealm`), else the database.
 */
export async function requireStepUpOnAdminMapping(
  q: Pick<Transaction, "queryAll">,
  realm: SsoRealm,
  a: AuthData,
): Promise<number> {
  if (realm.kind !== "organization") return 0;
  const rows = await q.queryAll<{ group_name: string; role: string; reach: unknown }>`
    SELECT g.group_name, g.role, g.reach
    FROM sso_group_roles g JOIN sso_connections c ON c.id = g.connection_id
    WHERE c.realm_kind = ${realm.kind} AND c.realm_id = ${realm.id}`;
  const admins = ssoAdminGroups(
    rows.map((r) => ({ group: r.group_name, role: r.role, reach: r.reach })),
  );
  if (admins.length) await requireStepUpFor(a, "privilegedRole", stepUpReadersFor(a));
  return admins.length;
}

/** What a saved connection trusts (no secret: only whether a new one is sent counts). */
const savedTrustOf = (c: ConnectionRow): SsoTrust => ({
  protocol: c.protocol,
  issuer: c.issuer,
  clientId: c.client_id,
  entityId: c.idp_entity_id,
  signInUrl: c.idp_sso_url,
  certificateFingerprint: c.idp_cert_fingerprint,
  attributeMap: { ...c.attribute_map },
  jit: c.jit,
});

async function saveConnection(
  realm: SsoRealm,
  input: SaveConnectionInput,
  a: AuthData,
  saver: OrgSaver | null,
): Promise<SsoConnectionWire> {
  if (input.protocol !== "saml" && input.protocol !== "oidc")
    throw coded.invalidArgument("identity_sso_invalid", "protocol: saml or oidc");
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!label || label.length > 60 || /[\p{Cc}\p{Cf}]/u.test(label))
    throw coded.invalidArgument("identity_sso_invalid", "label: up to 60 characters");
  if (!Number.isInteger(input.revision) || input.revision < 0)
    throw coded.invalidArgument("identity_sso_invalid", "revision: a whole number");
  // Fix round 2, B2 (ACA-3565): the always-asked decision and both writes (the connection, then its
  // group mapping) happen in ONE transaction that holds the realm's lock. Two saves sent at once
  // (each with the current revision, each asking nothing on its own) used to interleave as
  // "connection A, connection B, groups B, groups A" and leave B's provider behind A's admin
  // mapping without anyone confirming it. Now the second save waits, sees the new revision and is
  // refused with identity_sso_changed; what one save decided is exactly what it writes.
  const tx = await db.begin();
  try {
    await lockSsoRealm(tx, realm);
    await saveConnectionIn(tx, realm, input, label, a, saver);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return connectionWire((await connectionOf(realm))!);
}

/** `saveConnection`'s decision and writes, inside its transaction and under the realm's lock. */
async function saveConnectionIn(
  tx: Transaction,
  realm: SsoRealm,
  input: SaveConnectionInput,
  label: string,
  a: AuthData,
  saver: OrgSaver | null,
): Promise<void> {
  const by = a.userID;
  const existing = fixConn(
    await tx.queryRow<ConnectionRow>`
      SELECT * FROM sso_connections WHERE realm_kind = ${realm.kind} AND realm_id = ${realm.id}
      FOR UPDATE`,
  );
  if ((existing?.revision ?? 0) !== input.revision)
    throw coded.aborted("identity_sso_changed", "someone changed this; reload and try again");
  const defaults = DEFAULT_ATTRIBUTES[input.protocol];
  const attributeMap: AttributeMap = { ...defaults, ...input.attributeMap };
  if (!Object.values(attributeMap).every((v) => typeof v === "string" && ATTR.test(v)))
    throw coded.invalidArgument("identity_sso_invalid", "attributeMap: attribute names only");
  const groups = parseGroupRoles(realm.kind, input.groupToRole ?? []);
  // An organization's groups give at most what the member saving them holds (role and reach).
  if (realm.kind === "organization") {
    if (!saver)
      throw coded.permissionDenied("identity_sso_admin_only", "only the organization can do that");
    for (const g of groups) {
      if (g.role !== "admin" && g.role !== "viewer") continue;
      const problem = groupRoleProblem(saver.member, saver.reach, {
        role: g.role,
        academyIds: orgAcademyIdsOf(g.reach),
      });
      if (problem) throw coded.permissionDenied("identity_sso_group_above_you", problem);
    }
  }
  // An academy's connection makes no accounts: only its members sign in through it.
  const jit = realm.kind !== "academy" && input.jit === true;

  let saml: {
    entityId: string;
    ssoUrl: string;
    cert: ReturnType<typeof parseCertificate> | null;
  } | null = null;
  let oidc: {
    issuer: string;
    clientId: string;
    sealed: { blob: string; keyId: string } | null;
  } | null = null;
  if (input.protocol === "saml") {
    const entityId = typeof input.saml?.entityId === "string" ? input.saml.entityId.trim() : "";
    if (!entityId || entityId.length > 500)
      throw coded.invalidArgument("identity_sso_invalid", "entityId is required");
    const cert = input.saml?.certificate ? parseCertificate(input.saml.certificate) : null;
    if (!cert && !existing?.idp_cert_pem)
      throw coded.invalidArgument(
        "identity_sso_certificate_invalid",
        "paste the provider's signing certificate",
      );
    saml = { entityId, ssoUrl: HTTPS(input.saml?.signInUrl, "signInUrl"), cert };
  } else {
    const clientId = typeof input.oidc?.clientId === "string" ? input.oidc.clientId.trim() : "";
    if (!clientId || clientId.length > 300 || /\s/.test(clientId))
      throw coded.invalidArgument("identity_sso_invalid", "clientId is required");
    const secretValue = input.oidc?.clientSecret;
    if (
      secretValue !== undefined &&
      (typeof secretValue !== "string" || !secretValue || secretValue.length > 1000)
    )
      throw coded.invalidArgument(
        "identity_sso_invalid",
        "clientSecret: the provider's client secret",
      );
    oidc = {
      issuer: HTTPS(input.oidc?.issuer, "issuer"),
      clientId,
      sealed: secretValue
        ? keyring().seal(secretValue, `sso-client-secret:${realm.kind}:${realm.id}`)
        : null,
    };
    if (!oidc.sealed && !existing?.client_secret_sealed)
      throw coded.invalidArgument("identity_sso_invalid", "clientSecret is required");
  }

  // CTO 3 Dec (ACA-3565): SETTING or CHANGING a mapping that gives organization admin is the
  // always-asked `privilegedRole` act: "Confirm it's you" for the member saving it, before anything
  // is written, and the save's security event counts those mappings. Keeping an admin mapping
  // while changing what decides who is in its group (the provider, its secret or certificate, the
  // groups claim, jit off to on) is the same act (fix round 1, B1). Applying a saved mapping at
  // sign-in (settleClaims) or through SCIM asks nothing: no person is saving anything there.
  const savedGroups =
    realm.kind === "organization" ? await savedGroupRoles(tx, existing?.id ?? null) : [];
  const privileged =
    realm.kind === "organization"
      ? ssoPrivilegedSave(
          savedGroups,
          groups,
          ssoTrustChanges(
            existing ? savedTrustOf(existing) : null,
            {
              protocol: input.protocol,
              issuer: oidc?.issuer ?? null,
              clientId: oidc?.clientId ?? null,
              entityId: saml?.entityId ?? null,
              signInUrl: saml?.ssoUrl ?? null,
              certificateFingerprint: saml
                ? (saml.cert?.fingerprint ??
                  (existing?.protocol === "saml" ? existing.idp_cert_fingerprint : null))
                : null,
              attributeMap: { ...attributeMap },
              jit,
            },
            !!oidc?.sealed,
          ),
        )
      : [];
  // ACA-4025 (CTO 3 Dec): the save that FIRST makes the connection admin-mapped inherits what was
  // set up while nothing asked (a SCIM token, verified domains). Read here, under the realm's lock
  // that the SCIM mint, the domain acts and every SCIM write also take, so nothing lands between
  // this list and the write. The member names that list in this same save (the one their "Confirm
  // it's you" below covers), or it is refused with the list; the live token is revoked with the
  // save. ACA-4029: the list also names every directory membership stored in the groups the save
  // makes admin; the ones the member does not name are dropped with the save.
  // ACA-4052 (CTO 3 Dec): EVERY save does this, not only the first. A later save that maps a group
  // to admin anew (or widens one) lists the memberships stored in those groups (a viewer-era token
  // may have put someone in a group nobody mapped then), keeps the ones the member names and drops
  // the rest, or is refused with the list; no domain or token to confirm on a later save. On a
  // first save `ssoPrivilegedMappingChanges` is every admin group sent, as before.
  const adminAnew =
    realm.kind === "organization" && existing
      ? ssoPrivilegedMappingChanges(savedGroups, groups)
      : [];
  const directory =
    realm.kind === "organization" && existing && adminAnew.length
      ? ssoAdminMappingDirectory(
          savedGroups,
          groups,
          await liveDirectoryOf(tx, existing.id, adminAnew),
        )
      : null;
  if (directory && !ssoDirectoryConfirmed(directory, input.confirmDirectory))
    throw confirmDirectoryRefusal(directory);
  const dropped = directory ? ssoUnconfirmedMemberships(directory, input.confirmDirectory) : [];
  if (privileged.length) await requireStepUpFor(a, "privilegedRole", stepUpReadersFor(a));

  // The revision is checked again by the write itself: an update only lands on the revision this
  // save read (and locked), and no row back means someone else's save got there first.
  const saved = await tx.queryRow<{ id: string }>`
    INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status,
      idp_entity_id, idp_sso_url, idp_cert_pem, idp_cert_fingerprint, idp_cert_not_after,
      issuer, client_id, client_secret_sealed, client_secret_key_id,
      attribute_map, jit, revision, created_by, updated_by)
    VALUES (${existing?.id ?? uuidv7()}, ${realm.kind}, ${realm.id}, ${input.protocol}, ${label}, 'draft',
      ${saml?.entityId ?? null}, ${saml?.ssoUrl ?? null}, ${saml?.cert?.pem ?? null},
      ${saml?.cert?.fingerprint ?? null}, ${saml?.cert?.notAfter ?? null},
      ${oidc?.issuer ?? null}, ${oidc?.clientId ?? null}, ${oidc?.sealed?.blob ?? null},
      ${oidc?.sealed?.keyId ?? null}, ${JSON.stringify(attributeMap)}::text::jsonb, ${jit},
      1, ${by}, ${by})
    ON CONFLICT (realm_kind, realm_id) DO UPDATE SET
      protocol = EXCLUDED.protocol, label = EXCLUDED.label,
      idp_entity_id = EXCLUDED.idp_entity_id, idp_sso_url = EXCLUDED.idp_sso_url,
      idp_cert_pem = CASE WHEN EXCLUDED.protocol = 'saml'
        THEN coalesce(EXCLUDED.idp_cert_pem, sso_connections.idp_cert_pem) ELSE NULL END,
      idp_cert_fingerprint = CASE WHEN EXCLUDED.protocol = 'saml'
        THEN coalesce(EXCLUDED.idp_cert_fingerprint, sso_connections.idp_cert_fingerprint) ELSE NULL END,
      idp_cert_not_after = CASE WHEN EXCLUDED.protocol = 'saml'
        THEN coalesce(EXCLUDED.idp_cert_not_after, sso_connections.idp_cert_not_after) ELSE NULL END,
      issuer = EXCLUDED.issuer, client_id = EXCLUDED.client_id,
      client_secret_sealed = CASE WHEN EXCLUDED.protocol = 'oidc'
        THEN coalesce(EXCLUDED.client_secret_sealed, sso_connections.client_secret_sealed) ELSE NULL END,
      client_secret_key_id = CASE WHEN EXCLUDED.protocol = 'oidc'
        THEN coalesce(EXCLUDED.client_secret_key_id, sso_connections.client_secret_key_id) ELSE NULL END,
      attribute_map = EXCLUDED.attribute_map, jit = EXCLUDED.jit,
      -- A changed connection must pass its test again before anyone signs in with it.
      status = CASE WHEN sso_connections.status = 'disabled' THEN 'disabled' ELSE 'draft' END,
      last_test_passed = NULL, revision = sso_connections.revision + 1,
      updated_by = EXCLUDED.updated_by, updated_at = now()
    WHERE sso_connections.revision = ${input.revision}
    RETURNING id`;
  if (!saved)
    throw coded.aborted("identity_sso_changed", "someone changed this; reload and try again");
  const id = saved.id;
  // Written with the save: a save that is rolled back leaves no event, and one that commits always has it.
  await recordSecurityEventIn(tx, {
    action: "sso.connection.saved",
    actorId: by,
    realm,
    details: {
      protocol: input.protocol,
      groups: groups.length,
      privilegedGroups: privileged.length,
      jit,
      certificateChanged: !!saml?.cert,
      secretChanged: !!oidc?.sealed,
      verifiedDomainsConfirmed: directory?.verifiedDomains.length ?? 0,
      scimTokenRevoked: directory?.revokeScimToken === true,
      directoryMembershipsConfirmed: (directory?.memberships?.length ?? 0) - dropped.length,
      directoryMembershipsDropped: dropped.length,
    },
  });
  // ACA-4025: invalidated, not rotated. Directory sync is off until an owner mints a new token
  // (scim.action.ts), which on this now admin-mapped connection asks them to confirm it's them.
  if (directory?.revokeScimToken) {
    await tx.exec`
      UPDATE sso_connections SET scim_enabled = false, scim_token_hash = NULL, updated_at = now()
      WHERE id = ${id}`;
    await recordSecurityEventIn(tx, {
      action: "sso.scim.disabled",
      actorId: by,
      realm,
      details: { revokedByAdminMapping: true },
    });
  }
  // ACA-4029, ACA-4052: the stored memberships of the new admin groups the member did not name are
  // dropped with the save (same transaction, same proof). A dropped membership never gave what
  // this save maps (its group gave less before it); the directory re-adds the real ones through a
  // token minted under "Confirm it's you".
  if (dropped.length)
    await tx.exec`
      DELETE FROM scim_group_members
      WHERE connection_id = ${id}
        AND (group_name, user_id) IN (
          SELECT * FROM unnest(${dropped.map((m) => m.group)}::text[], ${dropped.map((m) => m.userId)}::text[]))`;
  // Same transaction: a SCIM recompute never sees the mapping half replaced, and no other save's
  // mapping can land between this connection and its groups.
  await tx.exec`DELETE FROM sso_group_roles WHERE connection_id = ${id}`;
  for (const [i, g] of groups.entries())
    await tx.exec`
      INSERT INTO sso_group_roles (connection_id, group_name, role, reach, position)
      VALUES (${id}, ${g.group}, ${g.role}, ${JSON.stringify(g.reach)}::text::jsonb, ${i})`;
}

/* -------------------------------------------------------------------------------- domains */

async function addDomain(
  realm: SsoRealm,
  raw: string,
  by: string,
  privilegedGroups = 0,
): Promise<SsoConnectionWire> {
  const conn = await connectionOf(realm);
  if (!conn)
    throw coded.failedPrecondition("identity_sso_connect_first", "save the connection first");
  const domain = (raw ?? "").trim().toLowerCase().replace(/^@/, "").replace(/\.$/, "");
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
    throw coded.invalidArgument(
      "identity_sso_domain_invalid",
      "an email domain such as example.com",
    );
  if (PUBLIC_MAIL.has(domain) || /(^|\.)academorix\.(com|online|app|dev)$/.test(domain))
    throw coded.invalidArgument("identity_sso_domain_invalid", "a domain your organization owns");
  const n = await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM sso_domains WHERE connection_id = ${conn.id}`;
  if ((n?.n ?? 0) >= 20)
    throw coded.resourceExhausted("identity_sso_domain_limit", "at most 20 domains");
  await db.exec`
    INSERT INTO sso_domains (id, connection_id, domain, verification_token)
    VALUES (${uuidv7()}, ${conn.id}, ${domain}, ${randomBytes(16).toString("hex")})
    ON CONFLICT (connection_id, domain) DO NOTHING`;
  await recordSecurityEvent({
    action: "sso.domain.added",
    actorId: by,
    realm,
    details: { domain, privilegedGroups },
  });
  return connectionWire(conn);
}

/** An `sso_domains` row as a removal returns it (to put it back). */
export interface DomainRow {
  id: string;
  connection_id: string;
  domain: string;
  verification_token: string;
  status: string;
  verified_at: Date | null;
  failed_checks: number;
  last_checked_at: Date | null;
  lapse_protected_at: Date | null;
}

/**
 * Put removed domains back (a removal's undo, org-sso-lockout.ts `assertDomainChangeHeld`). A row
 * already back is fine; a domain another organization verified inside the window can't come back
 * (one verified owner per domain), and is never silently skipped: `DomainTakenDuringUndo`, which
 * the caller turns into a typed refusal and a high Ops alert (auth realm r4).
 */
export async function restoreRemovedDomains(rows: readonly DomainRow[]): Promise<void> {
  for (const r of rows) {
    const back = await db.queryRow<{ id: string }>`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status,
        verified_at, failed_checks, last_checked_at, lapse_protected_at)
      VALUES (${r.id}, ${r.connection_id}, ${r.domain}, ${r.verification_token}, ${r.status},
        ${r.verified_at}, ${r.failed_checks}, ${r.last_checked_at}, ${r.lapse_protected_at})
      ON CONFLICT DO NOTHING
      RETURNING id`;
    if (back) continue;
    const ours = await db.queryRow<{ id: string }>`
      SELECT id FROM sso_domains WHERE connection_id = ${r.connection_id} AND domain = ${r.domain}`;
    if (!ours) throw new DomainTakenDuringUndo(r.domain);
  }
}

/**
 * The status a domain shows: `lapsed_protected` for a verified domain past its failed checks that
 * stays verified because dropping it would lock out an owner or admin (`recheckDomains`).
 */
export function domainStatusWord(d: { status: string; failed_checks: number }): string {
  return d.status === "verified" && d.failed_checks >= DOMAIN_FAILURES
    ? "lapsed_protected"
    : d.status;
}

/** TXT lookups, injectable for tests. */
export type TxtResolver = (name: string) => Promise<string[]>;

/** The realm's verified domains now (an organization's guests are the addresses on none). */
async function verifiedDomainsOf(conn: ConnectionRow): Promise<string[]> {
  return (
    await db.queryAll<{ domain: string }>`
      SELECT domain FROM sso_domains WHERE connection_id = ${conn.id} AND status = 'verified'
      ORDER BY domain`
  ).map((r) => r.domain);
}

/**
 * Verify a domain by its TXT record. In an organization that requires single sign-on, refused
 * while it would turn an owner or admin into a guest (the first verified domain makes everyone off
 * it one; org-sso-lockout.ts). `actorUserId` decides whether that refusal names them.
 * `privilegedGroups` is the admin-mapped count the caller's step-up answered (ACA-4019), for the
 * event.
 */
export async function verifyDomain(
  realm: SsoRealm,
  raw: string,
  by: string,
  txt: TxtResolver = systemResolverTxt,
  actorUserId: string | null = null,
  privilegedGroups = 0,
): Promise<SsoConnectionWire> {
  const conn = await connectionOf(realm);
  const domain = (raw ?? "").trim().toLowerCase();
  const row = conn
    ? await db.queryRow<{
        id: string;
        verification_token: string;
        status: string;
        verified_at: Date | null;
      }>`
        SELECT id, verification_token, status, verified_at FROM sso_domains
        WHERE connection_id = ${conn.id} AND domain = ${domain}`
    : null;
  if (!conn || !row) throw coded.notFound("identity_sso_domain_not_found", "domain not found");
  const found = (await txt(txtNameOf(domain))).some(
    (v) => v.trim() === txtValueOf(row.verification_token),
  );
  if (!found)
    throw coded.failedPrecondition(
      "identity_sso_domain_txt_missing",
      "the TXT record was not found yet",
    );
  const before = await verifiedDomainsOf(conn);
  const adds = !before.includes(domain);
  if (adds) await assertDomainChangeKeepsOwners(realm, before, [...before, domain], actorUserId);
  try {
    await db.exec`
      UPDATE sso_domains SET status = 'verified', verified_at = coalesce(verified_at, now())
      WHERE id = ${row.id}`;
    // Proved again: a lapse it was kept through ends here (auth realm r4).
    await db.exec`
      UPDATE sso_domains SET failed_checks = 0, last_checked_at = now(), lapse_protected_at = NULL
      WHERE id = ${row.id}`;
  } catch (e) {
    if ((e as { code?: string }).code === "23505" || /unique|duplicate/i.test(String(e)))
      throw coded.alreadyExists(
        "identity_sso_domain_taken",
        "another organization verified this domain",
      );
    throw e;
  }
  // Checked again after the commit (auth realm r3; org-sso-lockout.ts): a concurrent "require
  // single sign-on" can't turn this verify into a lockout.
  if (adds)
    await assertDomainChangeHeld(
      realm,
      before,
      () => verifiedDomainsOf(conn),
      actorUserId,
      async () => {
        await db.exec`
          UPDATE sso_domains SET status = ${row.status}, verified_at = ${row.verified_at}
          WHERE id = ${row.id}`;
      },
      domain,
    );
  // One event, once the verify stands (ACA-4025 folded the second, actor-less one it used to add).
  await recordSecurityEvent({
    action: "sso.domain.verified",
    actorId: by,
    realm,
    details: { domain, privilegedGroups },
  });
  return connectionWire(conn);
}

/**
 * Remove a domain. In an organization that requires single sign-on, refused while it would turn an
 * owner or admin into a guest (org-sso-lockout.ts); `actorUserId` decides whether that names them.
 */
async function removeDomain(
  realm: SsoRealm,
  raw: string,
  by: string,
  actorUserId: string | null = null,
): Promise<SsoConnectionWire> {
  const conn = await connectionOf(realm);
  if (!conn) throw coded.notFound("identity_sso_domain_not_found", "domain not found");
  const domain = (raw ?? "").trim().toLowerCase();
  const before = await verifiedDomainsOf(conn);
  const drops = before.includes(domain);
  if (drops)
    await assertDomainChangeKeepsOwners(
      realm,
      before,
      before.filter((d) => d !== domain),
      actorUserId,
    );
  const removed = await db.queryAll<DomainRow>`
    DELETE FROM sso_domains WHERE connection_id = ${conn.id} AND domain = ${domain}
    RETURNING id, connection_id, domain, verification_token, status, verified_at, failed_checks,
      last_checked_at, lapse_protected_at`;
  // Checked again after the commit (auth realm r3; org-sso-lockout.ts): a concurrent "require
  // single sign-on" can't turn this removal into a lockout. Undone by putting the row back.
  if (drops)
    await assertDomainChangeHeld(
      realm,
      before,
      () => verifiedDomainsOf(conn),
      actorUserId,
      () => restoreRemovedDomains(removed),
      domain,
    );
  await recordSecurityEvent({
    action: "sso.domain.removed",
    actorId: by,
    realm,
    details: { domain: domain.slice(0, 64) },
  });
  return connectionWire(conn);
}

/**
 * An organization member's domain act, after `organizationSsoDomain`'s guard (manage_sso). Adding
 * or verifying a domain on an admin-mapped connection asks the member to confirm it's them first
 * (ACA-4019, `requireStepUpOnAdminMapping`); removing one narrows whose addresses the connection
 * trusts and asks nothing. `txt` is injectable for tests.
 *
 * ACA-4025: add and verify take the realm's lock (`lockSsoRealm`, as a save and the SCIM mint do),
 * read the mapping under it and hold it until the domain is written. A mapping save waits for them
 * (and then lists the new verified domain to confirm), or they wait for the save (and then ask).
 */
export async function organizationDomainAct(
  realm: SsoRealm,
  a: AuthData,
  action: "add" | "verify" | "remove",
  raw: string,
  txt: TxtResolver = systemResolverTxt,
): Promise<SsoConnectionWire> {
  if (action !== "add" && action !== "verify") return removeDomain(realm, raw, a.userID, a.userID);
  // The lock is held by `tx` while the domain writes (their own statements) commit; nothing in
  // addDomain / verifyDomain takes it again.
  const tx = await db.begin();
  try {
    await lockSsoRealm(tx, realm);
    const privileged = await requireStepUpOnAdminMapping(tx, realm, a);
    const out =
      action === "add"
        ? await addDomain(realm, raw, a.userID, privileged)
        : await verifyDomain(realm, raw, a.userID, txt, a.userID, privileged);
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/* ------------------------------------------------------------------------ the endpoints */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** One family of endpoints per realm kind; the realm always comes from the caller. */
async function manage<T>(
  who: () => Promise<{ a: AuthData; realm: SsoRealm }> | { a: AuthData; realm: SsoRealm },
  op: string,
  key: string | undefined,
  run: (realm: SsoRealm, a: AuthData) => Promise<T>,
): Promise<T> {
  const { a, realm } = await who();
  if (!key) return run(realm, a);
  return idempotent(
    idempotencyStore,
    { tenant: realm.id, actor: idempotencyActor(a), op, key },
    () => run(realm, a),
  );
}

const view = async (realm: SsoRealm) => {
  const c = await connectionOf(realm);
  return { connection: c ? await connectionWire(c) : null };
};

/*
 * An organization's single sign-on: its owners, and admins who reach every academy
 * (`requireOrgPermission(id, "manage_sso")`, CTO ruling 28 Nov 2026); anyone else not_found (not a
 * member) or permission_denied (a viewer, or an admin of chosen academies).
 */

export const getOrganizationSso = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/organizations/:id/sso" },
  async (req: { id: string }): Promise<{ connection: SsoConnectionWire | null }> =>
    guard(async () => {
      const org = await requireOrgPermission(req.id, "manage_sso");
      return manage(() => org, "", undefined, view);
    }),
);

export const saveOrganizationSso = api(
  { expose: true, auth: true, method: "PUT", path: "/organizations/:id/sso", sensitive: true },
  async (req: SaveConnectionInput & Idem & { id: string }): Promise<SsoConnectionWire> =>
    guard(async () => {
      const org = await requireOrgPermission(req.id, "manage_sso");
      return manage(
        () => org,
        "saveSso",
        req.idempotencyKey,
        (realm, a) => saveConnection(realm, req, a, org),
      );
    }),
);

export const organizationSsoDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/sso/domains",
  },
  async (req: {
    id: string;
    action: "add" | "verify" | "remove";
    domain: string;
  }): Promise<SsoConnectionWire> =>
    guard(async () => {
      const org = await requireOrgPermission(req.id, "manage_sso");
      return manage(
        () => org,
        "",
        undefined,
        (realm, a) => organizationDomainAct(realm, a, req.action, req.domain),
      );
    }),
);

export const getAuthoritySso = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/authority/sso",
    tags: ["authority"],
  },
  async (): Promise<{ connection: SsoConnectionWire | null }> =>
    guard(() => manage(authorityAdmin, "", undefined, view)),
);

export const saveAuthoritySso = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/authority/sso",
    tags: ["authority"],
    sensitive: true,
  },
  async (req: SaveConnectionInput & Idem): Promise<SsoConnectionWire> =>
    guard(() =>
      manage(authorityAdmin, "saveSso", req.idempotencyKey, (realm, a) =>
        saveConnection(realm, req, a, null),
      ),
    ),
);

export const authoritySsoDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/authority/sso/domains",
    tags: ["authority"],
  },
  async (req: {
    action: "add" | "verify" | "remove";
    domain: string;
  }): Promise<SsoConnectionWire> =>
    guard(() =>
      manage(authorityAdmin, "", undefined, (realm, a) =>
        req.action === "add"
          ? addDomain(realm, req.domain, a.userID)
          : req.action === "verify"
            ? verifyDomain(realm, req.domain, a.userID)
            : removeDomain(realm, req.domain, a.userID),
      ),
    ),
);

/** Start a sign-in test: the administrator signs in at the provider; nobody is signed in by it. */
async function startTest(realm: SsoRealm, a: AuthData): Promise<{ startUrl: string }> {
  const conn = await connectionOf(realm);
  if (!conn)
    throw coded.failedPrecondition("identity_sso_connect_first", "save the connection first");
  return {
    startUrl: `${apiBase()}/public/sso/start?test=${encodeURIComponent(await newTestTicket(conn.id, a.userID))}`,
  };
}

export const testOrganizationSso = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/sso/test",
    sensitive: true,
  },
  async (req: { id: string }): Promise<{ startUrl: string }> =>
    guard(async () => {
      const org = await requireOrgPermission(req.id, "manage_sso");
      return manage(() => org, "", undefined, startTest);
    }),
);

export const testAuthoritySso = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/authority/sso/test",
    tags: ["authority"],
    sensitive: true,
  },
  async (): Promise<{ startUrl: string }> =>
    guard(() => manage(authorityAdmin, "", undefined, startTest)),
);

export const getAcademySso = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/identity/academy/sso" },
  async (): Promise<{ connection: SsoConnectionWire | null }> =>
    guard(() => manage(() => academyAdmin(), "", undefined, view)),
);

export const saveAcademySso = api(
  { expose: true, auth: true, method: "PUT", path: "/identity/academy/sso", sensitive: true },
  async (req: SaveConnectionInput & Idem): Promise<SsoConnectionWire> =>
    guard(() =>
      manage(
        () => academyAdmin(),
        "saveSso",
        req.idempotencyKey,
        (realm, a) => saveConnection(realm, req, a, null),
      ),
    ),
);

export const academySsoDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/academy/sso/domains",
  },
  async (req: {
    action: "add" | "verify" | "remove";
    domain: string;
  }): Promise<SsoConnectionWire> =>
    guard(() =>
      manage(
        () => academyAdmin(),
        "",
        undefined,
        (realm, a) =>
          req.action === "add"
            ? addDomain(realm, req.domain, a.userID)
            : req.action === "verify"
              ? verifyDomain(realm, req.domain, a.userID)
              : removeDomain(realm, req.domain, a.userID),
      ),
    ),
);

export const testAcademySso = api(
  { expose: true, auth: true, method: "POST", path: "/identity/academy/sso/test", sensitive: true },
  async (): Promise<{ startUrl: string }> =>
    guard(() => manage(() => academyAdmin(), "", undefined, startTest)),
);

/* ------------------------------------------------------------------- discovery and start */

export interface DiscoverWire {
  /** `sso`: go to `startUrl`; `methods`: show the realm's other methods. */
  next: "sso" | "methods";
  sso: { label: string; protocol: string; required: boolean } | null;
  startUrl: string | null;
}

/** The connection that signs in an email on a host, or null (same answer for every reason). */
export async function connectionForEmail(
  host: string,
  email: string,
): Promise<ConnectionRow | null> {
  const e = normalizeEmail(email ?? "");
  const at = e.lastIndexOf("@");
  if (at < 1) return null;
  const domain = e.slice(at + 1);
  const conn = fixConn(
    await db.queryRow<ConnectionRow>`
    SELECT c.* FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
    WHERE d.domain = ${domain} AND d.status = 'verified' AND c.status = 'configured'`,
  );
  if (!conn) return null;
  // The host decides the realm: the connection's own realm host, or a platform host (auth., app.).
  const { realm } = await tenancy.realmByHost({ host: host ?? "" });
  if (!realm) return null;
  if (realm.kind === "platform") return conn;
  return realm.kind === conn.realm_kind && realm.id === conn.realm_id ? conn : null;
}

/**
 * `POST /public/sign-in/discover` — email-first home-realm discovery. Public and rate-limited;
 * the answer is `methods` whenever the address has no single sign-on here (unknown address,
 * no account, another realm's domain), so it never says whether an account exists.
 */
export const discoverSignIn = api(
  { expose: true, auth: false, method: "POST", path: "/public/sign-in/discover", sensitive: true },
  async (req: { host: string; email: string }): Promise<DiscoverWire> =>
    guard(async () => {
      await hitIp(signupAttempts, DISCOVER_IP);
      const conn = await connectionForEmail(req.host, req.email);
      if (!conn) return { next: "methods", sso: null, startUrl: null };
      const { policy } =
        conn.realm_kind === "academy"
          ? await academySignInPolicy(conn.realm_id)
          : await tenancy.realmPolicy({ kind: conn.realm_kind, id: conn.realm_id });
      const start = new URL(`${apiBase()}/public/sso/start`);
      start.searchParams.set("connection", toPublicId("ssoConnection", conn.id));
      start.searchParams.set("return", req.host ?? "");
      return {
        next: "sso",
        sso: {
          label: conn.label,
          protocol: conn.protocol,
          required: policy.sso.required || !!policy.methods.required?.includes("sso"),
        },
        startUrl: start.toString(),
      };
    }),
);

/** Buttons on a realm's sign-in page: label and protocol of a configured connection. */
export const ssoButtons = api(
  { expose: false, method: "POST", path: "/internal/identity/sso-buttons" },
  async (req: {
    kind: string;
    id: string;
  }): Promise<{ buttons: { key: string; label: string; protocol: string }[] }> =>
    guard(async () => {
      const c = await db.queryRow<{ id: string; label: string; protocol: string }>`
        SELECT id, label, protocol FROM sso_connections
        WHERE realm_kind = ${req.kind} AND realm_id = ${req.id} AND status = 'configured'`;
      return {
        buttons: c
          ? [{ key: toPublicId("ssoConnection", c.id), label: c.label, protocol: c.protocol }]
          : [],
      };
    }),
);

/** Whether a realm has a connection whose last test passed (tenancy refuses "SSO required" before). */
export const ssoReady = api(
  { expose: false, method: "POST", path: "/internal/identity/sso-ready" },
  async (req: { kind: string; id: string }): Promise<{ ready: boolean }> =>
    guard(async () => {
      const c = await db.queryRow<{ ok: boolean }>`
        SELECT (status = 'configured' AND last_test_passed IS TRUE) AS ok FROM sso_connections
        WHERE realm_kind = ${req.kind} AND realm_id = ${req.id}`;
      return { ready: c?.ok === true };
    }),
);

/* ------------------------------------------------------------------------ provider calls */

/** SAML InResponseTo cache in the database: every instance sees every request id; once. */
export const samlRequestCache: CacheProvider = {
  async saveAsync(key, value) {
    await db.exec`INSERT INTO sso_saml_requests (request_id) VALUES (${key}) ON CONFLICT DO NOTHING`;
    return { value, createdAt: Date.now() };
  },
  async getAsync(key) {
    const r = await db.queryRow<{ created_at: Date }>`
      SELECT created_at FROM sso_saml_requests
      WHERE request_id = ${key} AND created_at > now() - interval '10 minutes'`;
    return r ? r.created_at.toISOString() : null;
  },
  async removeAsync(key) {
    if (!key) return null;
    const r = await db.queryRow<{ request_id: string }>`
      DELETE FROM sso_saml_requests WHERE request_id = ${key} RETURNING request_id`;
    return r?.request_id ?? null;
  },
};

/** A cache wrapper that remembers the request id node-saml saves or looks up (state binding). */
function watchingCache(seen: { id: string | null }): CacheProvider {
  return {
    saveAsync: (k, v) => {
      seen.id = k;
      return samlRequestCache.saveAsync(k, v);
    },
    getAsync: (k) => {
      seen.id = k;
      return samlRequestCache.getAsync(k);
    },
    removeAsync: (k) => samlRequestCache.removeAsync(k),
  };
}

export function samlFor(
  conn: ConnectionRow,
  cache: CacheProvider = samlRequestCache,
  opts: { forceAuthn?: boolean } = {},
): SAML {
  const nodeSaml = loadNodeSaml();
  return new nodeSaml.SAML({
    // A step-up asks the provider to sign the person in again (ForceAuthn, sso-step-up-rule.ts).
    forceAuthn: opts.forceAuthn === true,
    callbackUrl: acsUrl(),
    entryPoint: conn.idp_sso_url ?? undefined,
    issuer: spEntityId(toPublicId("ssoConnection", conn.id)),
    audience: spEntityId(toPublicId("ssoConnection", conn.id)),
    idpIssuer: conn.idp_entity_id ?? undefined,
    idpCert: conn.idp_cert_pem ?? "",
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: nodeSaml.ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: 10 * 60_000,
    cacheProvider: cache,
    acceptedClockSkewMs: 120_000,
    disableRequestedAuthnContext: true,
  });
}

interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

const discoveryCache = new Map<string, { at: number; doc: OidcDiscovery }>();

/** The provider fetch: the network, with the public-host guard; replaceable in tests only. */
let providerFetch: typeof fetch = fetch;
export const setProviderFetchForTests = (f: typeof fetch) => {
  providerFetch = f;
};

/** The provider's OpenID configuration (cached 10 minutes); its issuer must be the one stored. */
export async function oidcDiscovery(
  issuer: string,
  fetcher: typeof fetch = providerFetch,
): Promise<OidcDiscovery> {
  const hit = discoveryCache.get(issuer);
  if (hit && Date.now() - hit.at < 600_000) return hit.doc;
  if (fetcher === fetch) await assertPublicHost(new URL(issuer).hostname);
  const r = await fetcher(`${issuer}/.well-known/openid-configuration`, {
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
  });
  if (!r.ok) throw new Error("discovery_failed");
  const doc = (await r.json()) as OidcDiscovery;
  for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"] as const)
    if (typeof doc[k] !== "string" || !doc[k].startsWith("https://"))
      throw new Error("discovery_invalid");
  if (doc.issuer.replace(/\/$/, "") !== issuer.replace(/\/$/, ""))
    throw new Error("issuer_mismatch");
  discoveryCache.set(issuer, { at: Date.now(), doc });
  return doc;
}

/* ------------------------------------------------------------------------------ states */

/** Why a provider round trip was started: a sign-in, an admin's test, or a step-up (sso-step-up.ts). */
export type SsoStatePurpose = "sign_in" | "test" | "step_up";

export async function newState(input: {
  connectionId: string;
  purpose: SsoStatePurpose;
  returnHost: string | null;
  startedBy: string | null;
  verifier?: string;
  nonce?: string;
  /** A step-up only: the session that asked, and the path of the realm host to return to. */
  sessionId?: string | null;
  returnPath?: string | null;
}): Promise<string> {
  const state = randomBytes(32).toString("base64url");
  const sealed = input.verifier
    ? keyring().seal(input.verifier, `sso-verifier:${sha(state)}`)
    : null;
  await db.exec`
    INSERT INTO sso_states (state_hash, connection_id, purpose, return_host, verifier_sealed,
      verifier_key_id, nonce_hash, started_by, session_id, return_path, expires_at)
    VALUES (${sha(state)}, ${input.connectionId}, ${input.purpose}, ${input.returnHost},
      ${sealed?.blob ?? null}, ${sealed?.keyId ?? null}, ${input.nonce ? sha(input.nonce) : null},
      ${input.startedBy}, ${input.sessionId ?? null}, ${input.returnPath ?? null},
      ${new Date(Date.now() + STATE_TTL_MS)})`;
  await db.exec`DELETE FROM sso_states WHERE expires_at < now() - interval '1 hour'`;
  await db.exec`DELETE FROM sso_saml_requests WHERE created_at < now() - interval '1 hour'`;
  return state;
}

/** A test ticket: a short-lived state the start endpoint turns into the provider redirect. */
async function newTestTicket(connectionId: string, by: string): Promise<string> {
  return newState({ connectionId, purpose: "test", returnHost: null, startedBy: by });
}

export interface UsedState {
  saml_request_id: string | null;
  connection_id: string;
  purpose: SsoStatePurpose;
  /** A step-up's session (the one to stamp) and where on the realm host to return. */
  session_id: string | null;
  return_path: string | null;
  return_host: string | null;
  /** When the state runs out; it started `STATE_TTL_MS` before (a step-up's round trip start). */
  expires_at: Date;
  verifier_sealed: string | null;
  verifier_key_id: string | null;
  nonce_hash: string | null;
  started_by: string | null;
}

/** Burn a state (once, unexpired). */
export async function takeState(state: string): Promise<UsedState | null> {
  return db.queryRow<UsedState>`
    UPDATE sso_states SET used_at = now()
    WHERE state_hash = ${sha(state ?? "")} AND used_at IS NULL AND expires_at > now()
    RETURNING connection_id, purpose, return_host, verifier_sealed, verifier_key_id, nonce_hash,
      started_by, saml_request_id, session_id, return_path, expires_at`;
}

/**
 * Where the browser goes to sign in at the provider. `forceReauth` (a step-up) asks the provider to
 * sign the person in again rather than answer from a session it holds: `prompt=login` and
 * `max_age=0` for OIDC, `ForceAuthn` for SAML (sso-step-up-rule.ts).
 */
export async function startUrlFor(
  conn: ConnectionRow,
  state: string,
  extra: { verifier?: string; nonce?: string; forceReauth?: boolean } = {},
): Promise<string> {
  if (conn.protocol === "saml") {
    const seen = { id: null as string | null };
    const url = await samlFor(conn, watchingCache(seen), {
      forceAuthn: extra.forceReauth === true,
    }).getAuthorizeUrlAsync(state, undefined, {});
    // The answer must be to THIS request: verifySaml compares its InResponseTo with this id.
    await db.exec`UPDATE sso_states SET saml_request_id = ${seen.id} WHERE state_hash = ${sha(state)}`;
    return url;
  }
  const doc = await oidcDiscovery(conn.issuer!);
  const u = new URL(doc.authorization_endpoint);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", conn.client_id!);
  u.searchParams.set("redirect_uri", oidcRedirectUri());
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", state);
  u.searchParams.set("nonce", extra.nonce!);
  u.searchParams.set(
    "code_challenge",
    createHash("sha256").update(extra.verifier!).digest("base64url"),
  );
  u.searchParams.set("code_challenge_method", "S256");
  if (extra.forceReauth === true) applyForceReauth(u);
  return u.toString();
}

/** Begin a sign-in (or a test) at the provider: answers the redirect address, or null. */
export async function beginSso(query: {
  connection?: string;
  return?: string;
  test?: string;
}): Promise<string | null> {
  let conn: ConnectionRow | null = null;
  let purpose: SsoStatePurpose = "sign_in";
  let returnHost: string | null = null;
  let startedBy: string | null = null;
  if (query.test) {
    const t = await takeState(query.test);
    if (!t || t.purpose !== "test") return null;
    conn = fixConn(
      await db.queryRow<ConnectionRow>`SELECT * FROM sso_connections WHERE id = ${t.connection_id}`,
    );
    purpose = "test";
    startedBy = t.started_by;
  } else {
    const uuid = tryFromPublicId("ssoConnection", query.connection ?? "");
    conn = uuid
      ? fixConn(
          await db.queryRow<ConnectionRow>`SELECT * FROM sso_connections WHERE id = ${uuid} AND status = 'configured'`,
        )
      : null;
    returnHost = (query.return ?? "").trim().toLowerCase().slice(0, 253) || null;
  }
  if (!conn || conn.status === "disabled") return null;
  // Back only to a platform host or a host of this connection's own realm.
  if (returnHost) {
    const { realm } = await tenancy.realmByHost({ host: returnHost });
    const ok =
      !!realm &&
      (realm.kind === "platform" || (realm.kind === conn.realm_kind && realm.id === conn.realm_id));
    if (!ok) returnHost = null;
  }
  const verifier = conn.protocol === "oidc" ? randomBytes(32).toString("base64url") : undefined;
  const nonce = conn.protocol === "oidc" ? randomBytes(16).toString("base64url") : undefined;
  const state = await newState({
    connectionId: conn.id,
    purpose,
    returnHost,
    startedBy,
    ...(verifier ? { verifier } : {}),
    ...(nonce ? { nonce } : {}),
  });
  return startUrlFor(conn, state, { verifier, nonce });
}

/* ------------------------------------------------------------------- the provider's answer */

/** What a verified answer says about the person, in our words. */
export interface SsoClaims {
  subject: string;
  email: string | null;
  name: string | null;
  groups: string[];
  /** The provider says it proved a second factor. */
  mfa: boolean;
  /**
   * When the provider signed the person in (ms since the epoch): OIDC `auth_time`, SAML
   * `AuthnInstant`. A step-up refuses an answer without a fresh one (sso-step-up-rule.ts).
   */
  authAt?: number | null;
}

const asList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string")
    : typeof v === "string"
      ? [v]
      : [];
const first = (v: unknown): string | null => asList(v)[0] ?? null;

/** SAML authentication contexts that mean a second factor was proved (exact values only). */
export const SAML_MFA_CONTEXTS: readonly string[] = [
  "urn:oasis:names:tc:SAML:2.0:ac:classes:MobileTwoFactorContract",
  "urn:oasis:names:tc:SAML:2.0:ac:classes:MobileTwoFactorUnregistered",
  "urn:oasis:names:tc:SAML:2.0:ac:classes:TimeSyncToken",
  "urn:oasis:names:tc:SAML:2.0:ac:classes:Smartcard",
  "urn:oasis:names:tc:SAML:2.0:ac:classes:SmartcardPKI",
  "http://schemas.microsoft.com/claims/multipleauthn",
  "https://refeds.org/profile/mfa",
];

/** The assertion's AuthnContextClassRef values (never an attribute value). */
export function authnContextsOf(assertionXml: string): string[] {
  const re = /<(?:\w+:)?AuthnContextClassRef>\s*([^<\s]+)\s*<\/(?:\w+:)?AuthnContextClassRef>/g;
  return [...assertionXml.matchAll(re)].map((m) => m[1]!);
}

export function claimsFromSaml(p: Profile, map: AttributeMap): SsoClaims {
  const attrs = (p.attributes ?? p) as Record<string, unknown>;
  const assertionXml = p.getAssertionXml?.() ?? "";
  const contexts = authnContextsOf(assertionXml);
  return {
    subject: p.nameID,
    email: first(attrs[map.email]) ?? p.email ?? p.mail ?? (/@/.test(p.nameID) ? p.nameID : null),
    name: first(attrs[map.name]),
    groups: asList(attrs[map.groups]),
    mfa: contexts.some((c) => SAML_MFA_CONTEXTS.includes(c)),
    authAt: authnInstantOf(assertionXml),
  };
}

export function claimsFromOidc(c: Record<string, unknown>, map: AttributeMap): SsoClaims {
  const amr = asList(c["amr"]).map((x) => x.toLowerCase());
  return {
    subject: typeof c["sub"] === "string" ? c["sub"] : "",
    email: c["email_verified"] === false ? null : first(c[map.email]),
    name: first(c[map.name]),
    groups: asList(c[map.groups]),
    mfa: amr.some((x) => ["mfa", "otp", "hwk", "swk", "sms"].includes(x)),
    authAt: authTimeOf(c),
  };
}

/** Verify a SAML POST answer: the connection is found from the state (RelayState). */
export async function verifySaml(body: {
  SAMLResponse?: string;
  RelayState?: string;
}): Promise<{ conn: ConnectionRow; state: UsedState; claims: SsoClaims } | null> {
  const state = body.RelayState ? await takeState(body.RelayState) : null;
  if (!state || !body.SAMLResponse) return null;
  const conn = fixConn(
    await db.queryRow<ConnectionRow>`SELECT * FROM sso_connections WHERE id = ${state.connection_id}`,
  );
  if (!conn || conn.protocol !== "saml") return null;
  const seen = { id: null as string | null };
  const { profile } = await samlFor(conn, watchingCache(seen)).validatePostResponseAsync({
    SAMLResponse: body.SAMLResponse,
  });
  if (!profile?.nameID) return null;
  // Bound to the request this state started (no assertion posted under another browser's state).
  if (!state.saml_request_id || seen.id !== state.saml_request_id) return null;
  return { conn, state, claims: claimsFromSaml(profile, conn.attribute_map) };
}

/** Exchange an OIDC code and verify its ID token. */
export async function verifyOidc(
  query: { code?: string; state?: string },
  fetcher: typeof fetch = providerFetch,
): Promise<{ conn: ConnectionRow; state: UsedState; claims: SsoClaims } | null> {
  const state = query.state ? await takeState(query.state) : null;
  if (
    !state ||
    !query.code ||
    !state.verifier_sealed ||
    !state.verifier_key_id ||
    !state.nonce_hash
  )
    return null;
  const conn = fixConn(
    await db.queryRow<ConnectionRow>`SELECT * FROM sso_connections WHERE id = ${state.connection_id}`,
  );
  if (!conn || conn.protocol !== "oidc" || !conn.client_secret_sealed || !conn.client_secret_key_id)
    return null;
  const verifier = keyring().open(
    { keyId: state.verifier_key_id, blob: state.verifier_sealed },
    `sso-verifier:${sha(query.state!)}`,
  );
  const clientSecret = keyring().open(
    { keyId: conn.client_secret_key_id, blob: conn.client_secret_sealed },
    `sso-client-secret:${conn.realm_kind}:${conn.realm_id}`,
  );
  const doc = await oidcDiscovery(conn.issuer!, fetcher);
  if (fetcher === fetch) await assertPublicHost(new URL(doc.token_endpoint).hostname);
  const r = await fetcher(doc.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: query.code,
      redirect_uri: oidcRedirectUri(),
      client_id: conn.client_id!,
      client_secret: clientSecret,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
  });
  if (!r.ok) return null;
  const { id_token } = (await r.json()) as { id_token?: string };
  if (!id_token) return null;
  if (fetcher === fetch) await assertPublicHost(new URL(doc.jwks_uri).hostname);
  const { payload } = await jwtVerify(id_token, jwksFor(doc.jwks_uri), {
    issuer: doc.issuer,
    audience: conn.client_id!,
    clockTolerance: 120,
    algorithms: ["RS256", "RS384", "RS512", "PS256", "ES256", "ES384"],
    requiredClaims: ["sub", "exp", "iat", "nonce"],
  });
  if (typeof payload["nonce"] !== "string" || sha(payload["nonce"]) !== state.nonce_hash)
    return null;
  return {
    conn,
    state,
    claims: claimsFromOidc(payload as Record<string, unknown>, conn.attribute_map),
  };
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
/** The provider's signing keys (jose caches and refreshes them). Replaceable in tests. */
export let jwksFor = (uri: string) => {
  let set = jwksCache.get(uri);
  if (!set) jwksCache.set(uri, (set = createRemoteJWKSet(new URL(uri))));
  return set;
};
export const setJwksForTests = (f: typeof jwksFor) => {
  jwksFor = f;
};

/* ----------------------------------------------------------- from claims to a person */

export type SsoOutcome =
  | { ok: true; userId: string; mfa: boolean }
  | { ok: false; reason: "email_not_on_domain" | "no_role" | "no_account" | "not_allowed" };

/**
 * A provider (or SCIM) taking over an account its realm's verified domain owns: when the account
 * was never verified, whoever made it may have been an impostor holding a password for it, so its
 * password credential and every session go before it is marked verified. A verified account is
 * linked as it is.
 */
export async function secureClaimedAccount(userId: string): Promise<void> {
  const uuid = tryFromPublicId("user", userId);
  if (!uuid) return;
  const u = await db.queryRow<{ verified: boolean }>`
    SELECT "emailVerified" AS verified FROM "user" WHERE id = ${uuid}`;
  if (!u || u.verified) return;
  // ACA-2919: every token issued before the takeover is refused within 5 s, a JWT included.
  await revokeTokensBefore({ userId, cause: "account_claimed" });
  await db.exec`DELETE FROM account WHERE "userId" = ${uuid} AND "providerId" = 'credential'`;
  await db.exec`DELETE FROM "session" WHERE "userId" = ${uuid}`;
  await db.exec`UPDATE "user" SET "emailVerified" = true, "updatedAt" = now() WHERE id = ${uuid}`;
}

/** The role the person's groups give, in the realm's mapping (null = none). */
export async function roleFromGroups(
  conn: Pick<ConnectionRow, "id" | "realm_kind">,
  groups: readonly string[],
): Promise<GroupRoleWire | null> {
  if (!groups.length) return null;
  const rows = await db.queryAll<{
    group_name: string;
    role: string;
    reach: Record<string, unknown>;
  }>`
    SELECT group_name, role, reach FROM sso_group_roles
    WHERE connection_id = ${conn.id} AND group_name = ANY(${[...groups]}::text[])
    ORDER BY position`;
  if (!rows.length) return null;
  for (const r of rows) r.reach = json(r.reach);
  if (conn.realm_kind === "organization") {
    const admin = rows.find((r) => r.role === "admin");
    const r = admin ?? rows[0]!;
    // Several mapped groups: the widest reach of the chosen role.
    const same = rows.filter((x) => x.role === r.role);
    const every = same.some((x) => (x.reach as { academyIds?: unknown }).academyIds == null);
    const ids = every
      ? null
      : [...new Set(same.flatMap((x) => (x.reach as { academyIds?: string[] }).academyIds ?? []))];
    return { group: r.group_name, role: r.role, reach: { academyIds: ids } };
  }
  const r = rows[0]!;
  return { group: r.group_name, role: r.role, reach: r.reach };
}

/**
 * Whether a verified domain of the connection is `lapsed_protected` (kept verified past its failed
 * checks so no owner or admin is locked out, `recheckDomains`): it then grants no joins and links no
 * new provider subject (`settleClaims`).
 */
const isLapsed = (d: { failed_checks: number }) => d.failed_checks >= DOMAIN_FAILURES;

/**
 * Turn verified claims into an account with its realm role, under the trust rules above.
 *
 * Through a `lapsed_protected` domain (CTO rulings, 28 Nov 2026; auth realm r4 and r5) only a
 * provider subject already linked to this connection (`sso_identities`) signs in, and only while
 * its account already belongs to the realm. The address is never matched by email, so no new
 * subject is linked, no account is taken over (`secureClaimedAccount`) or made (just in time), and
 * no group mapping makes a newcomer a member: whoever bought the lapsed domain gains nothing. An
 * owner or admin who never signed in through the connection is refused too and uses break-glass.
 * Every refusal reads `not_allowed`. Proving the domain again restores normal linking.
 */
export async function settleClaims(conn: ConnectionRow, claims: SsoClaims): Promise<SsoOutcome> {
  const email = claims.email ? normalizeEmail(claims.email) : null;
  const domain = email ? email.slice(email.lastIndexOf("@") + 1) : null;
  const onDomain = domain
    ? await db.queryRow<{ failed_checks: number }>`
        SELECT failed_checks FROM sso_domains
        WHERE connection_id = ${conn.id} AND domain = ${domain} AND status = 'verified'`
    : null;
  if (!email || !onDomain) return { ok: false, reason: "email_not_on_domain" };
  const lapsed = isLapsed(onDomain);
  const subject = subjectHashOf(conn.id, claims.subject);
  const linked = await db.queryRow<{ user_id: string }>`
    SELECT user_id FROM sso_identities WHERE connection_id = ${conn.id} AND subject_hash = ${subject}`;
  // A lapsed domain links nothing new: without a linked subject the address is never looked up.
  const byEmail =
    linked || lapsed
      ? null
      : await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
  let userId = linked?.user_id ?? (byEmail ? toPublicId("user", byEmail.id) : null);
  // Academorix's own staff never sign in through a customer's provider.
  if (userId && (await isOperatorCached(userId))) return { ok: false, reason: "not_allowed" };
  const role = await roleFromGroups(conn, claims.groups);
  const existingRole =
    userId && conn.realm_kind === "authority"
      ? await db.queryRow`
          SELECT 1 AS x FROM authority_members
          WHERE authority_id = ${tryFromPublicId("authority", conn.realm_id)} AND user_id = ${userId}
            AND status = 'active'`
      : userId && conn.realm_kind === "academy"
        ? (await activeMembershipsOf(userId)).some((m) => (m.tenantId as string) === conn.realm_id)
        : userId
          ? (await tenancy.organizationRoleOf({ accountId: conn.realm_id, userId })).role
          : null;
  if (!lapsedDomainAllows({ lapsed, linkedSubject: !!linked, existingMember: !!existingRole })) {
    warn("sso sign-in refused: the domain's verification lapsed", {
      realmKind: conn.realm_kind,
      realmId: conn.realm_id,
    });
    return { ok: false, reason: "not_allowed" };
  }
  if (!role && !existingRole) return { ok: false, reason: "no_role" };
  if (!userId) {
    if (!conn.jit) return { ok: false, reason: "no_account" };
    const name = (claims.name ?? email.split("@")[0] ?? "").slice(0, 120);
    const [given, ...rest] = name.split(/\s+/);
    userId = (
      await identity.createUser({
        email,
        name,
        password: null,
        givenName: given || name,
        familyName: rest.join(" "),
        verified: true,
      })
    ).userId;
  }
  if (linked)
    await db.exec`
      UPDATE sso_identities SET last_seen_at = now()
      WHERE connection_id = ${conn.id} AND subject_hash = ${subject}`;
  else {
    await secureClaimedAccount(userId);
    await db.exec`
      INSERT INTO sso_identities (connection_id, subject_hash, user_id)
      VALUES (${conn.id}, ${subject}, ${userId})
      ON CONFLICT (connection_id, subject_hash) DO UPDATE SET last_seen_at = now()`;
  }
  if (role) await applyRole(conn, userId, role, "sso");
  return { ok: true, userId, mfa: claims.mfa };
}

/**
 * ACA-2773: end a deprovisioned person's sessions bound to a realm's own host (sign-in by realm):
 * the directory took them out of the organization or suspended them as an official, so nothing
 * signed in on that realm's host survives. Recorded as one `session.revoked` (the count and the
 * way only). Sessions on the platform hosts are dealt with per academy (academy-removal.ts).
 */
export async function endRealmSessions(
  kind: "organization" | "authority",
  realmId: string,
  userId: string,
  source: "sso" | "scim",
): Promise<number> {
  const userUuid = tryFromPublicId("user", userId);
  if (!userUuid) return 0;
  const ended = await db.queryAll<{ id: string }>`
    DELETE FROM "session" WHERE "userId" = ${userUuid} AND "realmKind" = ${kind}
      AND "realmId" = ${realmId}
    RETURNING id`;
  if (ended.length)
    await recordSecurityEvent({
      action: "session.revoked",
      subjectId: userId,
      realm: { kind, id: realmId },
      details: { reason: "deprovisioned", by: source, count: ended.length },
    });
  return ended.length;
}

/** Make the realm role so (organization: ADR 0030 grants via tenancy; authority: the member row). */
export async function applyRole(
  conn: Pick<ConnectionRow, "realm_kind" | "realm_id">,
  userId: string,
  role: GroupRoleWire | null,
  source: "sso" | "scim",
): Promise<void> {
  // An academy's roles are its own (iam); its connection never changes them.
  if (conn.realm_kind === "academy") return;
  if (conn.realm_kind === "organization") {
    const synced = await tenancy.syncSsoOrganizationMember({
      accountId: conn.realm_id,
      userId,
      role: role ? (role.role as "admin" | "viewer") : null,
      academyIds: role
        ? ((role.reach as { academyIds?: string[] | null }).academyIds ?? null)
        : null,
    });
    // ACA-2773: a leaver the directory made is out of the organization now (tenancy ended their
    // access in every academy it was their only way into): their sessions bound to the
    // organization's own host end too. A member an owner added keeps theirs (`role` stays set).
    if (!role && synced.role === null)
      await endRealmSessions("organization", conn.realm_id, userId, source);
    return;
  }
  const authorityUuid = tryFromPublicId("authority", conn.realm_id);
  if (!authorityUuid) return;
  // The directory changes only what the directory made: an official an administrator invited
  // (or any administrator) keeps their role and reach; a suspension an administrator set is never
  // lifted by single sign-on or SCIM; a leaver is suspended, never deleted.
  if (!role) {
    const suspended = await db.queryRow<{ user_id: string }>`
      UPDATE authority_members SET status = 'suspended', status_by = ${source}, updated_at = now()
      WHERE authority_id = ${authorityUuid} AND user_id = ${userId} AND NOT is_admin
        AND status = 'active'
      RETURNING user_id`;
    // ACA-2773: a suspended official's sessions on the authority's host end at once.
    if (suspended) await endRealmSessions("authority", conn.realm_id, userId, source);
    return;
  }
  const reach = parseAuthorityReach(role.reach);
  if (!reach || !(AUTHORITY_ROLES as readonly string[]).includes(role.role)) return;
  await db.exec`
    INSERT INTO authority_members (authority_id, user_id, role, is_admin, all_reach, office_ids,
      area_ids, sports, status, source, status_by)
    VALUES (${authorityUuid}, ${userId}, ${role.role as AuthorityRole}, false, ${reach.allReach},
      ${reach.officeIds}::text[], ${reach.areaIds}::text[], ${reach.sports}::text[], 'active',
      ${source}, ${source})
    ON CONFLICT (authority_id, user_id) DO UPDATE SET
      role = EXCLUDED.role, all_reach = EXCLUDED.all_reach, office_ids = EXCLUDED.office_ids,
      area_ids = EXCLUDED.area_ids, sports = EXCLUDED.sports,
      status = CASE WHEN authority_members.status = 'active' OR authority_members.status_by IN ('sso', 'scim')
                    THEN 'active' ELSE authority_members.status END,
      status_by = CASE WHEN authority_members.status = 'active' OR authority_members.status_by IN ('sso', 'scim')
                       THEN EXCLUDED.status_by ELSE authority_members.status_by END,
      updated_at = now()
    WHERE authority_members.source IN ('sso', 'scim') AND NOT authority_members.is_admin`;
}

/* ----------------------------------------------------------------------------- tests */

/** Record a sign-in test (shapes and counts only) and set the connection's status. */
export async function recordTest(
  conn: ConnectionRow,
  claims: SsoClaims | null,
  failure: string | null,
) {
  const shape = (v: string | null | string[]) =>
    v === null ? "missing" : Array.isArray(v) ? `list:${v.length}` : /@/.test(v) ? "email" : "text";
  const steps: TestStep[] = [
    { step: "reachable", passed: claims !== null, ...(failure ? { reason: failure } : {}) },
  ];
  if (conn.protocol === "saml")
    steps.push({
      step: "certificate",
      passed: !!conn.idp_cert_not_after && conn.idp_cert_not_after.getTime() > Date.now(),
      ...(conn.idp_cert_not_after &&
      conn.idp_cert_not_after.getTime() - Date.now() < 30 * 86_400_000
        ? { reason: "expires_soon" }
        : {}),
    });
  if (claims) {
    const sample = [
      { field: "email", shape: shape(claims.email) },
      { field: "name", shape: shape(claims.name) },
      { field: "groups", shape: shape(claims.groups) },
    ];
    steps.push({ step: "attributes", passed: !!claims.email, sample });
    const mapped = await db.queryAll<{ group_name: string; role: string }>`
      SELECT group_name, role FROM sso_group_roles
      WHERE connection_id = ${conn.id} AND group_name = ANY(${claims.groups}::text[])`;
    steps.push({
      step: "groups",
      passed: mapped.length > 0,
      mapped: mapped.map((m) => ({ group: m.group_name, role: m.role })),
      // Group names are the directory's, not a person's: shown so the admin can map them.
      unmapped: claims.groups.filter((g) => !mapped.some((m) => m.group_name === g)).slice(0, 50),
      ...(mapped.length ? {} : { reason: "no_group_gives_a_role" }),
    });
  }
  const passed = steps.every((s) => s.passed);
  await db.exec`
    UPDATE sso_connections SET last_test_at = now(), last_test_passed = ${passed},
      last_test_steps = ${JSON.stringify(steps)}::text::jsonb,
      status = CASE WHEN status = 'disabled' THEN 'disabled' WHEN ${passed} THEN 'configured' ELSE 'failing' END
    WHERE id = ${conn.id}`;
  return passed;
}

/** Where the browser lands after the provider: the auth page's single-sign-on step. */
/** The hand-off code travels in the fragment (never sent to a server, kept out of logs). */
export const completePage = (params: Record<string, string>) =>
  authPage(`/sso/complete#${new URLSearchParams(params).toString()}`);

/* --------------------------------------------------------------------- domain re-checks */

/** Failed daily checks in a row before a verified domain stops signing anyone in. */
export const DOMAIN_FAILURES = 3;

/**
 * Daily: every verified domain's TXT record is checked again. A record that seems gone (a lookup
 * failure reads the same) counts a failure; after DOMAIN_FAILURES in a row the domain goes back
 * to pending, so a lapsed domain stops trusting its provider and its next owner can prove it.
 *
 * Unless dropping it would lock out an owner or admin (organization- or academy-level) of an
 * organization that requires single sign-on (auth realm r3, CTO ruling 28 Nov 2026;
 * org-sso-lockout.ts `lapseVerdictFor`; its last verified domain always would, r4): then it stays
 * verified with a warning (`lapsed_protected`: verified, failed checks kept counting, the lapse's
 * start in `lapse_protected_at`), nobody is reclassified, the organization's owners and admins are
 * told in-app every day while it lasts (tenancy `alertOrganizationDomainLapsed`, one notice a day)
 * and Ops gets a log alert, a HIGH one from `DOMAIN_LAPSE_HIGH_ALERT_DAYS` (14) days on. It keeps
 * only the lockout protection: no account is made, taken over or joined through it (settleClaims,
 * scim.ts). It is never removed automatically: it ends when a human acts, the record proved again
 * (a check passes, or the domain is verified again) or the people moved off it, after which the
 * next check drops it. A policy that can't be read keeps the domain too (never a lockout on an
 * outage).
 */
export async function recheckDomains(
  txt: TxtResolver = systemResolverTxt,
  /** Only these connections' domains (tests); every connection by default. */
  connectionIds: readonly string[] | null = null,
): Promise<{ checked: number; dropped: number; kept: number }> {
  const only = connectionIds ? [...connectionIds] : null;
  const due = await db.queryAll<{
    id: string;
    domain: string;
    verification_token: string;
    failed_checks: number;
    connection_id: string;
    realm_kind: string;
    realm_id: string;
  }>`
    SELECT d.id, d.domain, d.verification_token, d.failed_checks, d.connection_id,
      c.realm_kind, c.realm_id
    FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
    WHERE d.status = 'verified'
      AND (${only === null}::boolean OR d.connection_id::text = ANY(${only ?? []}::text[]))
    ORDER BY d.last_checked_at NULLS FIRST LIMIT 500`;
  let dropped = 0;
  let kept = 0;
  for (const d of due) {
    const ok = (await txt(txtNameOf(d.domain))).some(
      (v) => v.trim() === txtValueOf(d.verification_token),
    );
    if (ok) {
      await db.exec`
        UPDATE sso_domains SET failed_checks = 0, last_checked_at = now(), lapse_protected_at = NULL
        WHERE id = ${d.id}`;
      continue;
    }
    if (d.failed_checks + 1 < DOMAIN_FAILURES) {
      await db.exec`
        UPDATE sso_domains SET failed_checks = failed_checks + 1, last_checked_at = now() WHERE id = ${d.id}`;
      continue;
    }
    const realm = { kind: d.realm_kind, id: d.realm_id };
    const verified = (
      await db.queryAll<{ domain: string }>`
        SELECT domain FROM sso_domains WHERE connection_id = ${d.connection_id} AND status = 'verified'`
    ).map((r) => r.domain);
    const verdict = await lapseVerdictFor(realm, verified, d.domain);
    if (verdict.kind === "drop") {
      await db.exec`
        UPDATE sso_domains SET status = 'pending', verified_at = NULL, failed_checks = 0,
          last_checked_at = now(), lapse_protected_at = NULL WHERE id = ${d.id}`;
      dropped++;
      continue;
    }
    const marked = await db.queryRow<{ lapse_protected_at: Date | null }>`
      UPDATE sso_domains SET failed_checks = failed_checks + 1, last_checked_at = now(),
        lapse_protected_at = coalesce(lapse_protected_at, now())
      WHERE id = ${d.id}
      RETURNING lapse_protected_at`;
    kept++;
    const people = verdict.locked.length;
    const age = domainLapseAge(marked?.lapse_protected_at ?? null);
    // The ops alert: a stable message for the log-based alert rule (ids, the domain and a count).
    warn("ops alert: sso domain lapse kept verified", {
      realmKind: d.realm_kind,
      realmId: d.realm_id,
      domain: d.domain,
      people,
      days: age.days,
    });
    await recordSecurityEvent({
      action: "sso.domain.lapse_protected",
      realm,
      details: { domain: d.domain.slice(0, 64), people },
    });
    if (age.high) {
      // The HIGH ops alert (CTO ruling, 28 Nov 2026): the lapse has lasted 14 days or more.
      logError("ops alert (high): sso domain lapse unresolved", {
        severity: "high",
        realmKind: d.realm_kind,
        realmId: d.realm_id,
        domain: d.domain,
        people,
        days: age.days,
      });
      await recordSecurityEvent({
        action: "sso.domain.lapse_escalated",
        realm,
        details: { domain: d.domain.slice(0, 64), people, days: age.days },
      });
    }
    // Owners and admins are warned every day it lasts (one notice a day: the intent's dedupe key),
    // also when who it protects couldn't be read (counted 0).
    if (d.realm_kind === "organization")
      await tenancy
        .alertOrganizationDomainLapsed({
          accountId: d.realm_id,
          domain: d.domain,
          people,
          at: new Date().toISOString(),
        })
        .catch((e: unknown) =>
          warn("lapsed domain alert not sent", {
            realmId: d.realm_id,
            error: e instanceof Error ? e.name : "error",
          }),
        );
  }
  return { checked: due.length, dropped, kept };
}

export const sweepSsoDomains = api(
  { expose: false, method: "POST", path: "/internal/identity/sso-domains/sweep" },
  async (): Promise<{ checked: number; dropped: number; kept: number }> =>
    guard(() => recheckDomains()),
);
