import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { toPublicId, tryFromPublicId } from "@academorix/db";
import { orgMayTake } from "@academorix/domain";
import { normalizeEmail } from "@academorix/identity";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import type { Transaction } from "encore.dev/storage/sqldb";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authorityCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { onDirectoryDisabled } from "./oauth/lifecycle";
import { requireOrgPermission } from "../../org/functions/org-guard.function";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import {
  applyRole,
  DOMAIN_FAILURES,
  lockSsoRealm,
  lockSsoRealmShared,
  requireStepUpOnAdminMapping,
  roleFromGroups,
  secureClaimedAccount,
} from "../../sso/actions/sso.action";

/*
 * SCIM 2.0 provisioning, an option a realm switches on (sign-in by realm, step d). The realm's
 * directory creates, changes and removes its people and pushes group membership; the realm role
 * follows the same group-to-role mapping as single sign-on (sso.ts), so joiners get their role
 * before they first sign in and leavers lose it at once.
 *
 *   POST /organizations/:id/sso/scim | POST /authority/sso/scim   switch on (a new token, shown
 *                                     once) or off; owners / admins, the authority's admins
 *   /scim/v2/Users, /scim/v2/Users/:id, /scim/v2/Groups, /scim/v2/Groups/:id   (bearer token)
 *
 * The token is stored as SHA-256 only. A SCIM user's address must be on one of the connection's
 * verified domains. Counts per day go to `scim_events`; no person data is logged.
 *
 * Minting or rotating the token (switching on, or on again) on an admin-mapped organization
 * connection (a saved group gives organization admin) is the always-asked `privilegedRole` act:
 * the token provisions people into that admin group, so the owner minting it confirms it's them
 * first, and the `sso.scim.enabled` event counts the admin groups and says whether it rotated
 * (ACA-4019, CTO 3 Dec; ids and counts only, never the token). The decision, the new hash and the
 * event happen in one transaction under the realm's lock (`lockSsoRealm`, as a save takes it).
 * Switching it off asks nothing. The save that first makes a connection admin-mapped revokes its
 * live token (sso.action.ts, ACA-4025): directory sync is off until an owner mints again here,
 * which then asks.
 *
 * Every SCIM write (create, change or delete a user; create, change or delete a group) holds the
 * realm's lock, shared, for the whole write and checks its token again under it (ACA-4029): it
 * lands wholly before a save that first makes the connection admin-mapped (which then lists the
 * memberships it stored, and drops the ones the owner does not confirm) or wholly after (when the
 * token that save revoked is refused). Reads take no lock.
 *
 * A person the directory switches off (`active: false`, or deleted) also loses every outside
 * assistant's OAuth grant at once, in every academy (ACA-2715, oauth/lifecycle.ts).
 */

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const SCIM_IP = { bucket: "scim-ip", max: 600, windowMs: 60_000 } as const satisfies RateLimitRule;
const USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
const GROUP_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:Group";
const LIST_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const ERROR_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:Error";

/* ------------------------------------------------------------------------ switch on / off */

async function setScim(kind: "organization" | "authority", id: string, on: boolean, a: AuthData) {
  if (!on) {
    const row = await db.queryRow<{ id: string }>`
      UPDATE sso_connections SET scim_enabled = false, scim_token_hash = NULL, updated_at = now()
      WHERE realm_kind = ${kind} AND realm_id = ${id} RETURNING id`;
    if (!row)
      throw coded.failedPrecondition("identity_sso_connect_first", "save the connection first");
    await recordSecurityEvent({
      action: "sso.scim.disabled",
      actorId: a.userID,
      realm: { kind, id },
    });
    return { enabled: false, token: null };
  }
  return mintScimToken({ kind, id }, a);
}

/**
 * Mint a new directory token (switching on) or rotate it (on again): one transaction under the
 * realm's lock reads the connection, asks "Confirm it's you" when it is admin-mapped (ACA-4019),
 * then writes the new hash and its security event together. Refused: nothing is written and the
 * old token keeps working.
 */
async function mintScimToken(
  realm: { kind: "organization" | "authority"; id: string },
  a: AuthData,
): Promise<{ enabled: boolean; token: string | null }> {
  const tx = await db.begin();
  try {
    await lockSsoRealm(tx, realm);
    const conn = await tx.queryRow<{ id: string; scim_enabled: boolean }>`
      SELECT id, scim_enabled FROM sso_connections
      WHERE realm_kind = ${realm.kind} AND realm_id = ${realm.id}
      FOR UPDATE`;
    if (!conn)
      throw coded.failedPrecondition("identity_sso_connect_first", "save the connection first");
    const privilegedGroups = await requireStepUpOnAdminMapping(tx, realm, a);
    const token = `amx_scim_${randomBytes(32).toString("base64url")}`;
    await tx.exec`
      UPDATE sso_connections SET scim_enabled = true, scim_token_hash = ${sha(token)},
        updated_at = now()
      WHERE id = ${conn.id}`;
    await recordSecurityEventIn(tx, {
      action: "sso.scim.enabled",
      actorId: a.userID,
      realm,
      details: { privilegedGroups, rotated: conn.scim_enabled },
    });
    await tx.commit();
    return { enabled: true, token };
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/**
 * Switch an organization's directory sync on (a new token, shown once) or off. Single sign-on
 * management (`manage_sso`: owners, and admins who reach every academy); minting the token is the
 * owners' alone (`mint_scim_token`, CTO ruling 28 Nov 2026): a directory token provisions people
 * into every academy of the organization. On an admin-mapped connection the owner also confirms
 * it's them, after the owner check (ACA-4019, `mintScimToken`).
 */
export const organizationScim = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/sso/scim",
    sensitive: true,
  },
  async (req: {
    id: string;
    enabled: boolean;
  }): Promise<{ enabled: boolean; token: string | null }> =>
    guard(async () => {
      const org = await requireOrgPermission(req.id, "manage_sso");
      const on = req.enabled === true;
      if (on && !orgMayTake(org.member, "mint_scim_token"))
        throw coded.permissionDenied(
          "identity_scim_owner_only",
          "only the organization's owners can turn on directory sync and mint its token",
        );
      return setScim("organization", req.id, on, org.a);
    }),
);

export const authorityScim = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/authority/sso/scim",
    tags: ["authority"],
    sensitive: true,
  },
  async (req: { enabled: boolean }): Promise<{ enabled: boolean; token: string | null }> =>
    guard(async () => {
      const a = authorityCaller();
      if (!a.authority.admin)
        throw coded.permissionDenied("identity_sso_admin_only", "only administrators can do that");
      return setScim("authority", a.authority.authorityID, req.enabled === true, a);
    }),
);

/* --------------------------------------------------------------------------- the protocol */

interface ScimConnection {
  id: string;
  realm_kind: "organization" | "authority";
  realm_id: string;
}

/** The connection a bearer token opens, read through `q` (the database, or a write's `tx`). */
async function connectionOfToken(
  header: string | undefined,
  q: Pick<Transaction, "queryRow"> = db,
): Promise<ScimConnection | null> {
  const token = header?.match(/^Bearer\s+(amx_scim_[A-Za-z0-9_-]{20,})$/)?.[1];
  if (!token) return null;
  return q.queryRow<ScimConnection>`
    SELECT id, realm_kind, realm_id FROM sso_connections
    WHERE scim_token_hash = ${sha(token)} AND scim_enabled AND status <> 'disabled'`;
}

/**
 * Run one SCIM write under the realm's lock (shared, ACA-4029), held until the write has finished:
 * the token is checked again once the lock is held, so a write queued behind a first admin
 * mapping that revoked its token is refused (401) instead of landing after it. The write's own
 * statements commit as they run (as before); the lock only orders them against a save, a mint and
 * a domain act of the same realm.
 */
async function underRealmLock<T>(
  header: string | undefined,
  write: (conn: ScimConnection) => Promise<T>,
): Promise<T> {
  const first = await connectionOfToken(header);
  if (!first) throw new ScimError(401, "invalid token");
  const tx = await db.begin();
  try {
    await lockSsoRealmShared(tx, { kind: first.realm_kind, id: first.realm_id });
    const conn = await connectionOfToken(header, tx);
    if (!conn || conn.id !== first.id) throw new ScimError(401, "invalid token");
    const out = await write(conn);
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

class ScimError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    readonly scimType?: string,
  ) {
    super(detail);
  }
}

async function count(connId: string, field: "joiners" | "leavers" | "changed" | "errors") {
  await db.rawExec(
    `INSERT INTO scim_events (connection_id, day, ${field}) VALUES ($1, current_date, 1)
     ON CONFLICT (connection_id, day) DO UPDATE SET ${field} = scim_events.${field} + 1`,
    connId,
  );
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 256 * 1024) throw new ScimError(413, "too large");
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
  } catch {
    throw new ScimError(400, "invalid JSON", "invalidSyntax");
  }
}

function emailOf(body: Record<string, unknown>): string | null {
  const emails = Array.isArray(body["emails"])
    ? (body["emails"] as { value?: unknown; primary?: unknown }[])
    : [];
  const v = (emails.find((e) => e.primary === true) ?? emails[0])?.value ?? body["userName"];
  return typeof v === "string" && v.includes("@") ? normalizeEmail(v) : null;
}

/**
 * Whether SCIM may provision a person with this address: it is on one of the connection's verified
 * domains, and that domain is not `lapsed_protected` (CTO ruling, 28 Nov 2026; auth realm r4: a
 * lapsed domain keeps only the lockout protection, so no account is made or taken over through it).
 */
async function provisionsAddress(connId: string, email: string): Promise<boolean> {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return !!(await db.queryRow`
    SELECT 1 AS x FROM sso_domains
    WHERE connection_id = ${connId} AND domain = ${domain} AND status = 'verified'
      AND failed_checks < ${DOMAIN_FAILURES}`);
}

/** Recompute a person's realm role from the groups the directory put them in. */
async function recompute(conn: ScimConnection, userId: string, active: boolean) {
  if (!active) {
    await applyRole(conn, userId, null, "scim");
    await onDirectoryDisabled(userId);
    return;
  }
  const groups = (
    await db.queryAll<{ group_name: string }>`
      SELECT group_name FROM scim_group_members WHERE connection_id = ${conn.id} AND user_id = ${userId}`
  ).map((g) => g.group_name);
  return applyRole(conn, userId, await roleFromGroups(conn, groups), "scim");
}

async function userResource(userId: string, conn: ScimConnection) {
  const u = await db.queryRow<{ email: string; name: string }>`
    SELECT email, name FROM "user" WHERE id = ${tryFromPublicId("user", userId)}`;
  if (!u) throw new ScimError(404, "not found");
  const linked = await db.queryRow`
    SELECT 1 AS x FROM sso_identities WHERE connection_id = ${conn.id} AND user_id = ${userId}`;
  if (!linked) throw new ScimError(404, "not found");
  const active =
    conn.realm_kind === "authority"
      ? !!(await db.queryRow`
          SELECT 1 AS x FROM authority_members
          WHERE authority_id = ${tryFromPublicId("authority", conn.realm_id)} AND user_id = ${userId} AND status = 'active'`)
      : !!(await tenancy.organizationRoleOf({ accountId: conn.realm_id, userId })).role;
  return {
    schemas: [USER_SCHEMA],
    id: userId,
    userName: u.email,
    displayName: u.name,
    emails: [{ value: u.email, primary: true }],
    active,
    meta: { resourceType: "User" },
  };
}

async function createUserFrom(conn: ScimConnection, body: Record<string, unknown>) {
  const email = emailOf(body);
  if (!email || !(await provisionsAddress(conn.id, email)))
    throw new ScimError(
      400,
      "the address must be on a verified domain in good standing",
      "invalidValue",
    );
  const name =
    (typeof body["displayName"] === "string" && body["displayName"].trim()) ||
    [
      ((body["name"] ?? {}) as { givenName?: string }).givenName,
      ((body["name"] ?? {}) as { familyName?: string }).familyName,
    ]
      .filter(Boolean)
      .join(" ") ||
    email.split("@")[0]!;
  const [given, ...rest] = name.slice(0, 120).split(/\s+/);
  const { userId } = await identity.createUser({
    email,
    name: name.slice(0, 120),
    password: null,
    givenName: given || name,
    familyName: rest.join(" "),
    verified: true,
  });
  // An unverified account on the realm's domain may have been made by an impostor (sso.ts).
  await secureClaimedAccount(userId);
  const subject = typeof body["externalId"] === "string" ? body["externalId"] : email;
  await db.exec`
    INSERT INTO sso_identities (connection_id, subject_hash, user_id)
    VALUES (${conn.id}, ${sha(`${conn.id}:${subject}`)}, ${userId})
    ON CONFLICT (connection_id, subject_hash) DO UPDATE SET user_id = EXCLUDED.user_id, last_seen_at = now()`;
  await recompute(conn, userId, body["active"] !== false);
  await count(conn.id, "joiners");
  return userResource(userId, conn);
}

async function patchUser(conn: ScimConnection, userId: string, body: Record<string, unknown>) {
  await userResource(userId, conn); // 404 for a person this connection does not hold
  let active: boolean | null = null;
  if (body["schemas"] && Array.isArray(body["Operations"])) {
    for (const op of body["Operations"] as { op?: string; path?: string; value?: unknown }[]) {
      if (String(op.op).toLowerCase() !== "replace") continue;
      if (op.path === "active")
        active = op.value === true || op.value === "True" || op.value === "true";
      else if (op.value && typeof op.value === "object" && "active" in (op.value as object))
        active = (op.value as { active: unknown }).active === true;
    }
  } else if (typeof body["active"] === "boolean") active = body["active"];
  if (active !== null) {
    await recompute(conn, userId, active);
    await count(conn.id, active ? "changed" : "leavers");
  }
  return userResource(userId, conn);
}

async function deleteUser(conn: ScimConnection, userId: string) {
  await userResource(userId, conn);
  await recompute(conn, userId, false);
  await db.exec`DELETE FROM scim_group_members WHERE connection_id = ${conn.id} AND user_id = ${userId}`;
  await count(conn.id, "leavers");
}

const groupId = (name: string) => Buffer.from(name, "utf8").toString("base64url");
const groupName = (id: string) => {
  const n = Buffer.from(id, "base64url").toString("utf8");
  if (!n || n.length > 256) throw new ScimError(404, "not found");
  return n;
};

async function groupResource(conn: ScimConnection, name: string) {
  const members = await db.queryAll<{ user_id: string }>`
    SELECT user_id FROM scim_group_members WHERE connection_id = ${conn.id} AND group_name = ${name}`;
  return {
    schemas: [GROUP_SCHEMA],
    id: groupId(name),
    displayName: name,
    members: members.map((m) => ({ value: m.user_id })),
    meta: { resourceType: "Group" },
  };
}

async function setMembers(conn: ScimConnection, name: string, add: string[], remove: string[]) {
  const touched = new Set<string>();
  for (const u of add) {
    if (
      !(await db.queryRow`SELECT 1 AS x FROM sso_identities WHERE connection_id = ${conn.id} AND user_id = ${u}`)
    )
      continue;
    await db.exec`
      INSERT INTO scim_group_members (connection_id, group_name, user_id) VALUES (${conn.id}, ${name}, ${u})
      ON CONFLICT DO NOTHING`;
    touched.add(u);
  }
  for (const u of remove) {
    await db.exec`
      DELETE FROM scim_group_members WHERE connection_id = ${conn.id} AND group_name = ${name} AND user_id = ${u}`;
    touched.add(u);
  }
  for (const u of touched) await recompute(conn, u, true);
  if (touched.size) await count(conn.id, "changed");
}

const memberIds = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v ? [v] : [])
    .map((m) => (m as { value?: unknown }).value)
    .filter((x): x is string => typeof x === "string" && !!tryFromPublicId("user", x));

async function patchGroup(conn: ScimConnection, name: string, body: Record<string, unknown>) {
  for (const op of (body["Operations"] as { op?: string; path?: string; value?: unknown }[]) ??
    []) {
    const kind = String(op.op).toLowerCase();
    const path = op.path ?? "";
    if (kind === "add" && (path === "members" || !path))
      await setMembers(conn, name, memberIds(op.value), []);
    else if (kind === "remove") {
      const m = path.match(/members\[value eq "([^"]+)"\]/);
      await setMembers(conn, name, [], m ? [m[1]!] : memberIds(op.value));
    } else if (kind === "replace" && path === "members") {
      const now = memberIds(op.value);
      const before = (await groupResource(conn, name)).members.map((m) => m.value);
      await setMembers(
        conn,
        name,
        now,
        before.filter((b) => !now.includes(b)),
      );
    }
  }
  return groupResource(conn, name);
}

function send(resp: ServerResponse, status: number, body?: unknown) {
  resp.statusCode = status;
  resp.setHeader("content-type", "application/scim+json");
  resp.setHeader("cache-control", "no-store");
  resp.end(body === undefined ? undefined : JSON.stringify(body));
}

const eqFilter = (filter: string | null, attr: string) =>
  filter?.match(new RegExp(`^${attr} eq "([^"]{1,320})"$`, "i"))?.[1] ?? null;

/** `/scim/v2/*` — Users and Groups for the connection the bearer token names. */
export const scimApi = api.raw(
  { expose: true, auth: false, method: "*", path: "/scim/v2/*path", sensitive: true },
  async (req, resp) => {
    let conn: ScimConnection | null = null;
    try {
      await hitIp(signupAttempts, SCIM_IP);
      conn = await connectionOfToken([req.headers.authorization].flat()[0]);
      if (!conn) throw new ScimError(401, "invalid token");
      const url = new URL(req.url ?? "/", "http://x");
      const [, , , resource, id] = url.pathname.split("/"); // "", "scim", "v2", resource, id
      const method = (req.method ?? "GET").toUpperCase();
      const header = [req.headers.authorization].flat()[0];
      // A write reads its body first (never while holding the lock), then runs under the lock.
      const body =
        method === "POST" || method === "PATCH" || method === "PUT" ? await readJson(req) : {};
      const locked = <T>(write: (c: ScimConnection) => Promise<T>) => underRealmLock(header, write);
      if (resource === "Users") {
        if (!id && method === "GET") {
          const email = eqFilter(url.searchParams.get("filter"), "userName");
          const user = email
            ? await db.queryRow<{
                id: string;
              }>`SELECT id FROM "user" WHERE email = ${normalizeEmail(email)}`
            : null;
          const found = user
            ? await userResource(toPublicId("user", user.id), conn).catch(() => null)
            : null;
          return send(resp, 200, {
            schemas: [LIST_SCHEMA],
            totalResults: found ? 1 : 0,
            Resources: found ? [found] : [],
          });
        }
        if (!id && method === "POST")
          return send(resp, 201, await locked((c) => createUserFrom(c, body)));
        if (id && !tryFromPublicId("user", id)) throw new ScimError(404, "not found");
        if (id && method === "GET") return send(resp, 200, await userResource(id, conn));
        if (id && (method === "PATCH" || method === "PUT"))
          return send(resp, 200, await locked((c) => patchUser(c, id, body)));
        if (id && method === "DELETE") {
          await locked((c) => deleteUser(c, id));
          return send(resp, 204);
        }
      }
      if (resource === "Groups") {
        if (!id && method === "GET") {
          const name = eqFilter(url.searchParams.get("filter"), "displayName");
          const found = name ? await groupResource(conn, name) : null;
          return send(resp, 200, {
            schemas: [LIST_SCHEMA],
            totalResults: found ? 1 : 0,
            Resources: found ? [found] : [],
          });
        }
        if (!id && method === "POST") {
          const name = typeof body["displayName"] === "string" ? body["displayName"].trim() : "";
          if (!name || name.length > 256)
            throw new ScimError(400, "displayName is required", "invalidValue");
          return send(
            resp,
            201,
            await locked(async (c) => {
              await setMembers(c, name, memberIds(body["members"]), []);
              return groupResource(c, name);
            }),
          );
        }
        if (id && method === "GET")
          return send(resp, 200, await groupResource(conn, groupName(id)));
        if (id && method === "PATCH") {
          const name = groupName(id);
          return send(resp, 200, await locked((c) => patchGroup(c, name, body)));
        }
        if (id && method === "DELETE") {
          const name = groupName(id);
          await locked(async (c) => {
            const members = (await groupResource(c, name)).members.map((m) => m.value);
            await setMembers(c, name, [], members);
          });
          return send(resp, 204);
        }
      }
      throw new ScimError(404, "not found");
    } catch (e) {
      if (conn) await count(conn.id, "errors").catch(() => undefined);
      if (e instanceof ScimError)
        return send(resp, e.status, {
          schemas: [ERROR_SCHEMA],
          status: String(e.status),
          detail: e.detail,
          ...(e.scimType ? { scimType: e.scimType } : {}),
        });
      warn("scim request failed", { error: e instanceof Error ? e.name : "error" });
      return send(resp, 500, { schemas: [ERROR_SCHEMA], status: "500", detail: "try again" });
    }
  },
);

/**
 * The protocol steps, for scim.test.ts (the raw endpoint is the only caller in production; it runs
 * every write through `underRealmLock`, as a test of the lock does).
 */
export const scimForTests = {
  connectionOfToken,
  underRealmLock,
  createUserFrom,
  patchUser,
  setMembers,
  deleteUser,
};
