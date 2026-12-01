import { randomBytes } from "node:crypto";

import { db } from "../../../../database/database";
import {
  ENDED_PURGE_DAYS,
  UNUSED_CLIENT_PURGE_DAYS,
  type ClientAuthMethod,
  type ClientKind,
  type ClientMetadata,
  type OAuthClient,
  type StoredGrant,
} from "./rules";

/*
 * The authorization server's rows (migration 43; migration 44 adds how each grant's consent was
 * signed in and the factor it relied on, ACA-2715). Every read a person makes filters on their own
 * user id here, never in a caller; ids are random, prefixed and never derived from a person.
 */

const DAY = 86_400_000;

/** A random id: `oag_` grants, `oaf_` token families, `oac_` registered clients. */
export const randomId = (prefix: "oag" | "oaf" | "oac"): string =>
  `${prefix}_${randomBytes(prefix === "oac" ? 12 : 16).toString("hex")}`;

/** A code or a refresh token: 32 random bytes, base64url, with a prefix that says what it is. */
export const randomSecret = (prefix: "oacd" | "oart" | "oacs"): string =>
  `${prefix}_${randomBytes(32).toString("base64url")}`;

interface ClientRow {
  id: string;
  kind: ClientKind;
  name: string;
  redirect_uris: string[];
  auth_method: ClientAuthMethod;
  secret_hash: string | null;
  client_uri: string | null;
  metadata_fetched_at: Date | null;
}

const client = (r: ClientRow): OAuthClient & { metadataFetchedAt: Date | null } => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  redirectUris: r.redirect_uris,
  authMethod: r.auth_method,
  secretHash: r.secret_hash,
  clientUri: r.client_uri,
  metadataFetchedAt: r.metadata_fetched_at,
});

export async function getClient(id: string) {
  const r = await db.queryRow<ClientRow>`
    SELECT id, kind, name, redirect_uris, auth_method, secret_hash, client_uri, metadata_fetched_at
    FROM oauth_clients WHERE id = ${id}`;
  return r ? client(r) : null;
}

/** A Dynamic Client Registration (RFC 7591): a new id, the secret only as a hash. */
export async function insertDynamicClient(
  meta: ClientMetadata,
  secretHash: string | null,
): Promise<string> {
  const id = randomId("oac");
  await db.exec`
    INSERT INTO oauth_clients
      (id, kind, name, redirect_uris, auth_method, secret_hash, client_uri, software_id, software_version)
    VALUES (${id}, 'dynamic', ${meta.name}, ${meta.redirectUris}::text[], ${meta.authMethod},
            ${secretHash}, ${meta.clientUri}, ${meta.softwareId}, ${meta.softwareVersion})`;
  return id;
}

/** A client known by its metadata document: written or refreshed from the document just fetched. */
export async function upsertMetadataClient(id: string, meta: ClientMetadata, now: Date) {
  await db.exec`
    INSERT INTO oauth_clients
      (id, kind, name, redirect_uris, auth_method, secret_hash, client_uri, software_id,
       software_version, metadata_fetched_at)
    VALUES (${id}, 'metadata_document', ${meta.name}, ${meta.redirectUris}::text[], 'none', NULL,
            ${meta.clientUri}, ${meta.softwareId}, ${meta.softwareVersion}, ${now})
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name, redirect_uris = EXCLUDED.redirect_uris, client_uri = EXCLUDED.client_uri,
      software_id = EXCLUDED.software_id, software_version = EXCLUDED.software_version,
      metadata_fetched_at = EXCLUDED.metadata_fetched_at
    WHERE oauth_clients.kind = 'metadata_document'`;
}

export async function touchClient(id: string, now: Date) {
  await db.exec`UPDATE oauth_clients SET last_used_at = ${now} WHERE id = ${id}`;
}

// --- grants ---------------------------------------------------------------------------------------

interface GrantRow {
  id: string;
  user_id: string;
  tenant_id: string;
  client_id: string;
  scopes: string[];
  resource: string;
  created_at: Date;
  expires_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  signed_in_with: string | null;
  step_up_at: Date | null;
}

export interface GrantRecord extends StoredGrant {
  createdAt: Date;
  lastUsedAt: Date | null;
  /** How the consenting session was made (`SignInMethod`); null before ACA-2715. */
  signedInWith: string | null;
  /** The factor proof the consent relied on (ACA-2715); null when it had none. */
  stepUpAt: Date | null;
}

const grant = (r: GrantRow): GrantRecord => ({
  id: r.id,
  userId: r.user_id,
  tenantId: r.tenant_id,
  clientId: r.client_id,
  scopes: r.scopes,
  resource: r.resource,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
  signedInWith: r.signed_in_with,
  stepUpAt: r.step_up_at,
});

export async function getGrant(id: string): Promise<GrantRecord | null> {
  const r = await db.queryRow<GrantRow>`
    SELECT id, user_id, tenant_id, client_id, scopes, resource, created_at, expires_at,
           last_used_at, revoked_at, signed_in_with, step_up_at
    FROM oauth_grants WHERE id = ${id}`;
  return r ? grant(r) : null;
}

/** The person's own grants (live first), across their academies. */
export async function grantsOfUser(userUuid: string, now: Date): Promise<GrantRecord[]> {
  const out: GrantRecord[] = [];
  for await (const r of db.query<GrantRow>`
    SELECT id, user_id, tenant_id, client_id, scopes, resource, created_at, expires_at,
           last_used_at, revoked_at, signed_in_with, step_up_at
    FROM oauth_grants
    WHERE user_id = ${userUuid} AND revoked_at IS NULL AND expires_at > ${now}
    ORDER BY created_at DESC
    LIMIT 100`)
    out.push(grant(r));
  return out;
}

/**
 * A new consent. The person's earlier live grant for the same client, academy and audience is
 * revoked with its tokens first (one live grant per app and academy). Returns the new id and how
 * many it replaced.
 */
export async function createGrant(g: {
  userUuid: string;
  tenantId: string;
  clientId: string;
  scopes: readonly string[];
  resource: string;
  expiresAt: Date;
  /** How the consenting session was made (ACA-2715). */
  signedInWith: string | null;
  /** The factor proof the consent relied on (ACA-2715). */
  stepUpAt: Date | null;
  now: Date;
}): Promise<{ id: string; replaced: string[] }> {
  const id = randomId("oag");
  const tx = await db.begin();
  try {
    const replaced: string[] = [];
    for await (const r of tx.query<{ id: string }>`
      UPDATE oauth_grants SET revoked_at = ${g.now}, revoked_reason = 'replaced'
      WHERE user_id = ${g.userUuid} AND tenant_id = ${g.tenantId} AND client_id = ${g.clientId}
        AND resource = ${g.resource} AND revoked_at IS NULL
      RETURNING id`)
      replaced.push(r.id);
    if (replaced.length)
      await tx.exec`
        UPDATE oauth_tokens SET revoked_at = ${g.now}
        WHERE grant_id = ANY(${replaced}::text[]) AND revoked_at IS NULL`;
    await tx.exec`
      INSERT INTO oauth_grants
        (id, user_id, tenant_id, client_id, scopes, resource, created_at, expires_at,
         signed_in_with, step_up_at)
      VALUES (${id}, ${g.userUuid}, ${g.tenantId}, ${g.clientId}, ${[...g.scopes]}::text[],
              ${g.resource}, ${g.now}, ${g.expiresAt}, ${g.signedInWith}, ${g.stepUpAt})`;
    await tx.commit();
    return { id, replaced };
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/**
 * Revokes a grant and every token born from it. `userUuid` limits it to the person's own grant;
 * null is the system (a member removed, an erasure). Returns the grant when this call revoked it.
 */
export async function revokeGrant(
  id: string,
  userUuid: string | null,
  reason: string,
  now: Date,
): Promise<GrantRecord | null> {
  const tx = await db.begin();
  try {
    const r = await tx.queryRow<GrantRow>`
      UPDATE oauth_grants SET revoked_at = ${now}, revoked_reason = ${reason}
      WHERE id = ${id} AND revoked_at IS NULL
        AND (${userUuid}::text IS NULL OR user_id = ${userUuid})
      RETURNING id, user_id, tenant_id, client_id, scopes, resource, created_at, expires_at,
                last_used_at, revoked_at, signed_in_with, step_up_at`;
    if (r)
      await tx.exec`
        UPDATE oauth_tokens SET revoked_at = ${now} WHERE grant_id = ${id} AND revoked_at IS NULL`;
    await tx.commit();
    return r ? grant(r) : null;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** The live grants of a person, in one academy or (tenantId null) in all of them. */
export async function liveGrantIds(userUuid: string, tenantId: string | null): Promise<string[]> {
  const out: string[] = [];
  for await (const r of db.query<{ id: string }>`
    SELECT id FROM oauth_grants
    WHERE user_id = ${userUuid} AND revoked_at IS NULL
      AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId})`)
    out.push(r.id);
  return out;
}

export async function touchGrant(id: string, now: Date) {
  await db.exec`UPDATE oauth_grants SET last_used_at = ${now} WHERE id = ${id}`;
}

/**
 * A use of the grant (an introspection): its last use moves on, at most once a minute, so the
 * academy's idle timeout counts from the app's last call (ACA-2715). Best effort.
 */
export async function touchGrantUse(id: string, now: Date) {
  const minuteAgo = new Date(now.getTime() - 60_000);
  await db.exec`
    UPDATE oauth_grants SET last_used_at = ${now}
    WHERE id = ${id} AND (last_used_at IS NULL OR last_used_at < ${minuteAgo})`.catch(
    () => undefined,
  );
}

// --- codes ------------------------------------------------------------------------------------------

interface CodeRow {
  grant_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  resource: string;
  scopes: string[];
  family_id: string;
  expires_at: Date;
  used_at: Date | null;
}

export async function insertCode(c: {
  codeHash: string;
  grantId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  scopes: readonly string[];
  expiresAt: Date;
}): Promise<void> {
  await db.exec`
    INSERT INTO oauth_codes
      (code_hash, grant_id, client_id, redirect_uri, code_challenge, resource, scopes, family_id, expires_at)
    VALUES (${c.codeHash}, ${c.grantId}, ${c.clientId}, ${c.redirectUri}, ${c.codeChallenge},
            ${c.resource}, ${[...c.scopes]}::text[], ${randomId("oaf")}, ${c.expiresAt})`;
}

/**
 * Reads a code and burns it in the same statement, right or wrong: the row as it was before
 * (`used_at` null on the first use), or null for a code that never existed.
 */
export async function burnCode(codeHash: string, now: Date) {
  const tx = await db.begin();
  let r: CodeRow | null;
  try {
    r = await tx.queryRow<CodeRow>`
      SELECT grant_id, client_id, redirect_uri, code_challenge, resource, scopes, family_id,
             expires_at, used_at
      FROM oauth_codes WHERE code_hash = ${codeHash} FOR UPDATE`;
    if (r)
      await tx.exec`UPDATE oauth_codes SET used_at = ${now} WHERE code_hash = ${codeHash} AND used_at IS NULL`;
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return r
    ? {
        grantId: r.grant_id,
        clientId: r.client_id,
        redirectUri: r.redirect_uri,
        codeChallenge: r.code_challenge,
        resource: r.resource,
        scopes: r.scopes,
        familyId: r.family_id,
        expiresAt: r.expires_at,
        usedAt: r.used_at,
      }
    : null;
}

// --- tokens -----------------------------------------------------------------------------------------

export async function insertToken(t: {
  id: string;
  kind: "refresh" | "access";
  grantId: string;
  familyId: string;
  clientId: string;
  scopes: readonly string[];
  expiresAt: Date;
}): Promise<void> {
  await db.exec`
    INSERT INTO oauth_tokens (id, kind, grant_id, family_id, client_id, scopes, expires_at)
    VALUES (${t.id}, ${t.kind}, ${t.grantId}, ${t.familyId}, ${t.clientId},
            ${[...t.scopes]}::text[], ${t.expiresAt})`;
}

interface TokenRow {
  id: string;
  kind: "refresh" | "access";
  grant_id: string;
  family_id: string;
  client_id: string;
  scopes: string[];
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
}

const token = (r: TokenRow) => ({
  id: r.id,
  kind: r.kind,
  grantId: r.grant_id,
  familyId: r.family_id,
  clientId: r.client_id,
  scopes: r.scopes,
  expiresAt: r.expires_at,
  usedAt: r.used_at,
  revokedAt: r.revoked_at,
});

export type TokenRecord = ReturnType<typeof token>;

export async function getToken(id: string): Promise<TokenRecord | null> {
  const r = await db.queryRow<TokenRow>`
    SELECT id, kind, grant_id, family_id, client_id, scopes, expires_at, used_at, revoked_at
    FROM oauth_tokens WHERE id = ${id}`;
  return r ? token(r) : null;
}

/** Marks a refresh token used, once: false when another request rotated it first (a replay). */
export async function rotateRefresh(id: string, now: Date): Promise<boolean> {
  const r = await db.queryRow<{ id: string }>`
    UPDATE oauth_tokens SET used_at = ${now}
    WHERE id = ${id} AND kind = 'refresh' AND used_at IS NULL AND revoked_at IS NULL
    RETURNING id`;
  return r !== null;
}

/** Revokes every token of a family (a replayed code or refresh token, or a revoked refresh token). */
export async function revokeFamily(familyId: string, now: Date): Promise<number> {
  const r = await db.queryRow<{ n: number }>`
    WITH d AS (
      UPDATE oauth_tokens SET revoked_at = ${now}
      WHERE family_id = ${familyId} AND revoked_at IS NULL RETURNING 1)
    SELECT count(*)::int AS n FROM d`;
  return r?.n ?? 0;
}

/** Revokes one access token by its id. */
export async function revokeToken(id: string, now: Date): Promise<boolean> {
  const r = await db.queryRow<{ id: string }>`
    UPDATE oauth_tokens SET revoked_at = ${now} WHERE id = ${id} AND revoked_at IS NULL RETURNING id`;
  return r !== null;
}

// --- housekeeping ---------------------------------------------------------------------------------

/**
 * Deletes what ended more than 30 days ago (codes, tokens, revoked or expired grants) and the
 * registered clients nobody used for 30 days and no grant names. Metadata-document clients are
 * kept: they are a cache of a public document and hold nothing of a person.
 */
export async function purgeEnded(now: Date) {
  const cutoff = new Date(now.getTime() - ENDED_PURGE_DAYS * DAY);
  const unused = new Date(now.getTime() - UNUSED_CLIENT_PURGE_DAYS * DAY);
  const count = async (q: AsyncIterable<{ n: number }>) => {
    let n = 0;
    for await (const r of q) n = r.n;
    return n;
  };
  const codes = await count(db.query<{ n: number }>`
    WITH d AS (DELETE FROM oauth_codes WHERE expires_at < ${cutoff} RETURNING 1)
    SELECT count(*)::int AS n FROM d`);
  const tokens = await count(db.query<{ n: number }>`
    WITH d AS (DELETE FROM oauth_tokens WHERE expires_at < ${cutoff} OR revoked_at < ${cutoff} RETURNING 1)
    SELECT count(*)::int AS n FROM d`);
  const grants = await count(db.query<{ n: number }>`
    WITH d AS (DELETE FROM oauth_grants WHERE expires_at < ${cutoff} OR revoked_at < ${cutoff} RETURNING 1)
    SELECT count(*)::int AS n FROM d`);
  const clients = await count(db.query<{ n: number }>`
    WITH d AS (
      DELETE FROM oauth_clients c
      WHERE c.kind = 'dynamic' AND coalesce(c.last_used_at, c.created_at) < ${unused}
        AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.client_id = c.id)
      RETURNING 1)
    SELECT count(*)::int AS n FROM d`);
  return { codes, tokens, grants, clients };
}
