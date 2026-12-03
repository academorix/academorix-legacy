import { randomBytes } from "node:crypto";

import { fromPublicId, isLtreePath, toPublicId, uuidv7, withTenant } from "@academorix/db";
import { STEP_UP_POLICY_FLAG } from "@academorix/domain";
import {
  aboveCeiling,
  apiKeyCeiling,
  validateApiKeyPermissions,
  type ApiKeyPermissions,
} from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, scopeWithinGrants, tenantCaller, toIamGrants } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { requireFresh, type FreshKind } from "../../../../../../platform/service-kit/step-up";
import { requireStepUpFor } from "../../../../../../platform/service-kit/step-up-policy";
import { claimStepUpProofFor } from "../../step_up/actions/step-up-claim.action";
import { recordAccountChange } from "./account-change";
import { API_KEY_PREFIX, hashOf, type ApiKeyAccess } from "../services/api-key-lookup.service";
import { recordAudit } from "../functions/audit-publish.function";
import { accountHasFactor } from "./member-factor-guard";
import { getOrm } from "../../../database/orm";
import { operatorName } from "./caller-names";

/**
 * ACA-2769 e1v: hold the creator's membership of this academy (FOR SHARE) for the rest of the
 * transaction, or refuse when it is no longer active. A key is made, or rotated, only while its
 * creator belongs here: a removal ending the membership at the same moment either waits for this
 * transaction and then revokes the new key with the others, or ended it first and no key is made.
 * Without it, a key made mid-removal outlived the removal's revocation and came back to life if
 * the person was ever invited back. Runs inside `withTenant` (RLS keeps it to the academy).
 */
async function holdCreatorMembership(em: EntityManager, creatorUuid: string): Promise<void> {
  const [held] = await em.execute<{ n: number }[]>(
    `SELECT 1 AS n FROM memberships
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND user_id = ?::uuid AND status = 'active'
      FOR SHARE`,
    [creatorUuid],
  );
  if (!held)
    throw coded.unauthenticated("identity_session_ended", "the session ended; sign in again");
}

/*
 * Academy API keys (Settings → Integrations & API, BL 3.1, S.13).
 *
 *   GET  /identity/api-keys                 the academy's keys (never a secret)
 *   POST /identity/api-keys                 create one; the secret is in this answer only
 *   PUT  /identity/api-keys/:keyId/revoke   stop a key at once (a second call is a no-op)
 *
 *   ACA-2769: create and rotate need a fresh strong "Confirm it's you", revoke a fresh one of any
 *   kind (`confirmedFor` below). ACA-3565: with the policy flag on, create and rotate are also
 *   the always-asked `apiAccess` act (`confirmedForKeyMint`).
 *
 * A key is `amx_` + 32 random bytes (base64url). Only its SHA-256 is stored, with a short prefix
 * to recognise it in the list. Presented as `Authorization: Bearer amx_…`, the authHandler
 * resolves it to its creator inside its academy (their grants, while their membership is still
 * active) with method `api_key`; a `read` key has every write refused (platform/service-kit/read-only.ts). A key
 * cannot reach identity's own account endpoints (sessions, switching, keys) — see
 * encore.service.ts. Managing keys needs `settings.tenant.edit` on the academy; every create and
 * revoke is audited.
 *
 * Scoped keys (row 20.30): a key is created for a scope (the whole academy or one node the
 * creator holds) with a level per permission group (Full / Read / None), capped by the creator's
 * own grants there, and an optional expiry. At every request the authHandler narrows the
 * creator's live grants to the key's scope and groups, so the key never holds more than them.
 */

const MAX_ACTIVE_KEYS = 20;

export interface ApiKeyView {
  /** apk_… */
  id: string;
  name: string;
  /** The first characters of the key, to recognise it ("amx_k3J9xQ"). */
  prefix: string;
  access: ApiKeyAccess;
  /** The node the key acts within; null = the whole academy. */
  scopePath: string | null;
  /** Permission group -> level; null = an older key acting with all its creator's grants. */
  permissions: Record<string, "full" | "read"> | null;
  /** After this instant the key no longer works; null = no expiry. */
  expiresAt: string | null;
  createdAt: string;
  createdByName: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface ApiKeyList {
  keys: ApiKeyView[];
  canManage: boolean;
}

interface Row {
  id: string;
  name: string;
  prefix: string;
  access: ApiKeyAccess;
  scope_path: string | null;
  permissions: ApiKeyPermissions | null;
  expires_at: Date | null;
  created_at: Date;
  created_by_name: string | null;
  last_used_at: Date | null;
  revoked_at: Date | null;
}

const view = (r: Row): ApiKeyView => ({
  id: toPublicId("apiKey", r.id),
  name: r.name,
  prefix: r.prefix,
  access: r.access,
  scopePath: r.scope_path,
  permissions: r.permissions,
  expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
  createdAt: new Date(r.created_at).toISOString(),
  createdByName: r.created_by_name ?? "",
  lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
  revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
});

const SELECT = `SELECT k.id, k.name, k.prefix, k.access, k.scope_path, k.permissions, k.expires_at,
    k.created_at, u.name AS created_by_name,
    k.last_used_at, k.revoked_at
  FROM api_keys k LEFT JOIN "user" u ON u.id = k.created_by`;

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? null;

function manager(): AuthData & { tenantID: string } {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", rootOf(a));
  return a;
}

/**
 * ACA-2769: "Confirm it's you" before a key changes (lib/step-up.ts `requireFresh`), after the
 * permission check so a member without it learns nothing. Making or rotating a key mints a
 * credential that acts as its creator: a `strong` act (passkey, authenticator code or backup code;
 * never the emailed code). Revoking only stops one: a `standard` act (a member's emailed code
 * counts). A member with nothing but the mailbox is told to turn on a factor
 * (`step_up_authenticator_required`). A key itself never steps up: an API key caller has no person
 * to prove a factor, so it is refused here too (keys are managed by people).
 */
async function confirmedFor(a: AuthData, kind: FreshKind): Promise<void> {
  if (a.method === "api_key")
    throw coded.permissionDenied("step_up_required", "manage API keys signed in as yourself");
  await requireFresh(a, kind, { enrolled: enrolledOf(a) });
}

const enrolledOf = (a: AuthData) => async () => ({
  enrolled: await accountHasFactor(fromPublicId("user", a.userID)),
});

/**
 * ACA-3565 (f3 review): making or rotating a key is the always-asked `apiAccess` act of the
 * "Confirm it's you" policy, on top of the key's own strong confirmation above (kept, flag on or
 * off): while the platform flag `security.stepUpPolicy` is on, the confirmation must also be the
 * prompt's own, inside the act's ten minutes, and bound to this kind of change in the ledger
 * (step-up-claim.action.ts), so a confirmation made for another act doesn't mint a key. A delegated
 * member with no session (a chat, an outside app) is refused.
 */
async function confirmedForKeyMint(a: AuthData): Promise<void> {
  await confirmedFor(a, "strong");
  await requireStepUpFor(a, "apiAccess", {
    flag: () => config.platformCapabilityFlag({ key: STEP_UP_POLICY_FLAG }),
    enrolled: enrolledOf(a),
    claim: (r) => claimStepUpProofFor(a, r),
  });
}

/**
 * The audit entry for a created key. The audit is published after the key is committed (a
 * different system, so not the same transaction); every entry carries a stable `dedupeKey`, so a
 * retry with the same `Idempotency-Key` re-publishes it and the audit consumer seals it exactly
 * once: the trail is never left without the key and never shows it created twice.
 */
async function auditCreated(a: AuthData & { tenantID: string }, r: Row, key: string) {
  await recordAudit(a, a.tenantID, {
    action: "api_key.created",
    scopePath: rootOf(a) ?? "root",
    target: { type: "api_key", id: toPublicId("apiKey", r.id), label: r.name },
    changes: [
      { field: "access", after: r.access, class: "public" },
      { field: "scopePath", after: r.scope_path ?? "academy", class: "public" },
      { field: "permissions", after: JSON.stringify(r.permissions ?? {}), class: "public" },
      ...(r.expires_at
        ? [
            {
              field: "expiresAt",
              after: new Date(r.expires_at).toISOString(),
              class: "public" as const,
            },
          ]
        : []),
    ],
    idempotencyKey: key,
    dedupeKey: `api_key.created:${key}`,
  });
  await tellKeyCreated(a, r.id, "create");
}

/**
 * ACA-2772: a key acts as its creator, so making one is an account change (`api_key.created` in
 * the account-event table): the security event, the security email and the push to the creator.
 * The audit line is the academy's own, above. Keyed by the key's id; never the secret or its prefix.
 */
async function tellKeyCreated(a: AuthData, keyUuid: string, via: "create" | "rotate") {
  await recordAccountChange({
    event: "api_key.created",
    userUuid: fromPublicId("user", a.userID),
    dedupe: keyUuid,
    actor: a.actingFor
      ? { userId: a.actingFor.operatorUserID, name: (await operatorName(a)) ?? "Operator" }
      : undefined,
    details: { via },
  });
}

/** The two entries of a rotation: the old key revoked, the new one created (with permissions). */
async function auditRotated(
  a: AuthData & { tenantID: string },
  oldId: string,
  oldName: string,
  fresh: Row,
  key: string,
) {
  await recordAudit(a, a.tenantID, {
    action: "api_key.revoked",
    scopePath: rootOf(a) ?? "root",
    target: { type: "api_key", id: toPublicId("apiKey", oldId), label: oldName },
    changes: [{ field: "rotatedTo", after: toPublicId("apiKey", fresh.id), class: "public" }],
    reason: "rotated",
    idempotencyKey: `${key}:revoked`,
    dedupeKey: `api_key.rotated:${key}:revoked`,
  });
  await recordAudit(a, a.tenantID, {
    action: "api_key.created",
    scopePath: rootOf(a) ?? "root",
    target: { type: "api_key", id: toPublicId("apiKey", fresh.id), label: fresh.name },
    changes: [
      { field: "rotatedFrom", after: toPublicId("apiKey", oldId), class: "public" },
      { field: "access", after: fresh.access, class: "public" },
      { field: "scopePath", after: fresh.scope_path ?? "academy", class: "public" },
      { field: "permissions", after: JSON.stringify(fresh.permissions ?? {}), class: "public" },
    ],
    reason: "rotated",
    idempotencyKey: `${key}:created`,
    dedupeKey: `api_key.rotated:${key}:created`,
  });
  await tellKeyCreated(a, fresh.id, "rotate");
}

/** Whether the caller manages the academy's keys: settings.tenant.edit on the academy root. */
function mayManage(a: AuthData): boolean {
  return can(a, "settings.tenant.edit", rootOf(a));
}

/** `GET /identity/api-keys` — the academy's keys, newest first (revoked ones included). */
export const listApiKeys = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/identity/api-keys" },
  async (): Promise<ApiKeyList> =>
    guard(async () => {
      const a = tenantCaller();
      const canManage = mayManage(a);
      if (!canManage) return { keys: [], canManage };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<Row[]>(`${SELECT} ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC`),
      );
      return { keys: rows.map(view), canManage };
    }),
);

export interface CreateApiKeyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  /** The node the key acts within (one the creator holds); null / absent = the whole academy. */
  scopePath?: string | null;
  /** Permission group id -> "full" | "read"; a group left out is none. At least one. */
  permissions: Record<string, "full" | "read">;
  /** ISO instant the key stops working; absent = no expiry. */
  expiresAt?: string | null;
}

/** The checked scope, permissions and expiry of a new key, or `invalid_argument`. */
export function checkKeyRequest(
  a: AuthData,
  req: Pick<CreateApiKeyRequest, "scopePath" | "permissions" | "expiresAt">,
  now = Date.now(),
): { scopePath: string | null; permissions: ApiKeyPermissions; expiresAt: Date | null } {
  let scopePath: string | null = null;
  if (req.scopePath) {
    scopePath = isLtreePath(req.scopePath) ? scopeWithinGrants(a, req.scopePath) : null;
    if (!scopePath)
      throw coded.invalidArgument(
        "identity_pick_scope_inside_your_own_access",
        "Pick a scope inside your own access",
      );
  }
  const raw = req.permissions ?? {};
  const problems = validateApiKeyPermissions(raw);
  if (problems.length)
    throw coded.invalidArgument("identity_invalid_argument", problems.join("; "));
  const permissions = raw as ApiKeyPermissions;
  if (Object.keys(permissions).length === 0)
    throw coded.invalidArgument(
      "identity_give_key_at_least_one_permission",
      "Give the key at least one permission",
    );
  const over = aboveCeiling(permissions, apiKeyCeiling(toIamGrants(a), scopePath ?? rootOf(a)));
  if (over.length)
    throw coded.invalidArgument(
      "identity_key_cannot_have_more_access",
      `A key can't have more access than you: ${over.join(", ")}`,
    );
  let expiresAt: Date | null = null;
  if (req.expiresAt) {
    expiresAt = new Date(req.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now)
      throw coded.invalidArgument(
        "identity_expiry_must_be_date_in_future",
        "The expiry must be a date in the future",
      );
  }
  return { scopePath, permissions, expiresAt };
}

/**
 * `POST /identity/api-keys` — the only answer that carries the secret. A replayed
 * Idempotency-Key never shows it again (`already_exists`): the secret is not kept anywhere.
 */
export const createApiKey = api(
  { expose: true, auth: true, method: "POST", path: "/identity/api-keys", sensitive: true },
  async (req: CreateApiKeyRequest): Promise<{ key: ApiKeyView; secret: string }> =>
    guard(async () => {
      const a = manager();
      await confirmedForKeyMint(a);
      const name = req.name?.trim() ?? "";
      if (!name || name.length > 60)
        throw coded.invalidArgument(
          "identity_give_key_name_60_characters",
          "Give the key a name (60 characters at most)",
        );
      const checked = checkKeyRequest(a, req);
      // Kept for the read-only middleware: a key with no Full group can't write anywhere.
      const access: ApiKeyAccess = Object.values(checked.permissions).includes("full")
        ? "write"
        : "read";
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "identity_idempotency_key_is_required",
          "Idempotency-Key is required",
        );
      const secret = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
      const id = uuidv7();
      const row = await withTenant(await getOrm(), a, async (em) => {
        const [dupe] = await em.execute<{ id: string }[]>(
          `SELECT id FROM api_keys WHERE idempotency_key = ?`,
          [req.idempotencyKey],
        );
        if (dupe) {
          // A retry after a failed audit publish: the key exists, so make sure its audit does.
          const [again] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [dupe.id]);
          if (again) await auditCreated(a, again, req.idempotencyKey);
          throw coded.alreadyExists(
            "identity_this_key_was_already_created",
            "This key was already created and its secret shown once. Create a new key if it was lost.",
          );
        }
        const [count] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM api_keys WHERE revoked_at IS NULL`,
        );
        if ((count?.n ?? 0) >= MAX_ACTIVE_KEYS)
          throw coded.failedPrecondition(
            "identity_academy_can_have_active_keys_revoke",
            `An academy can have ${MAX_ACTIVE_KEYS} active keys. Revoke one you no longer use.`,
          );
        await holdCreatorMembership(em, fromPublicId("user", a.userID));
        await em.execute(
          `INSERT INTO api_keys (id, tenant_id, created_by, name, prefix, key_hash, access,
             idempotency_key, scope_path, permissions, expires_at)
           VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?,
             ?, ?::jsonb, ?)`,
          [
            id,
            fromPublicId("user", a.userID),
            name,
            secret.slice(0, API_KEY_PREFIX.length + 6),
            hashOf(secret),
            access,
            req.idempotencyKey,
            checked.scopePath,
            JSON.stringify(checked.permissions),
            checked.expiresAt,
          ],
        );
        const [r] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [id]);
        return r!;
      });
      await auditCreated(a, row, req.idempotencyKey);
      return { key: view(row), secret };
    }),
);

/** `PUT /identity/api-keys/:keyId/revoke` — the key stops working on its next request. */
export const revokeApiKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/identity/api-keys/:keyId/revoke",
  },
  async (req: { keyId: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<ApiKeyView> =>
    guard(async () => {
      const a = manager();
      await confirmedFor(a, "standard");
      let uuid: string;
      try {
        uuid = fromPublicId("apiKey", req.keyId);
      } catch {
        throw coded.notFound("identity_api_key_not_found", "API key not found");
      }
      const { row, changed } = await withTenant(await getOrm(), a, async (em) => {
        const updated = await em.execute<{ id: string }[]>(
          `UPDATE api_keys SET revoked_at = now(), revoked_by = ?
            WHERE id = ? AND revoked_at IS NULL RETURNING id`,
          [fromPublicId("user", a.userID), uuid],
        );
        const [r] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [uuid]);
        return { row: r, changed: updated.length > 0 };
      });
      if (!row) throw coded.notFound("identity_api_key_not_found", "API key not found");
      if (changed)
        await recordAudit(a, a.tenantID, {
          action: "api_key.revoked",
          scopePath: rootOf(a) ?? "root",
          target: { type: "api_key", id: req.keyId, label: row.name },
          idempotencyKey: req.idempotencyKey,
        });
      return view(row);
    }),
);

/**
 * `PUT /identity/api-keys/:keyId/rotate` (E21) — a new secret for the same key: same name,
 * access, scope, permissions, expiry and creator (so it acts exactly as the old one did); the old
 * key is revoked in the same transaction, so at no point do two work. The new secret is in this
 * answer only; a replayed Idempotency-Key never shows it again (`already_exists`). A revoked or
 * expired key is not rotated: create a new one. Only the key's creator may rotate it
 * (`permission_denied` otherwise), because the new secret acts as the creator. Audited as `api_key.revoked` (old) plus
 * `api_key.created` (new), both with reason "rotated".
 */
export const rotateApiKey = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/identity/api-keys/:keyId/rotate",
    sensitive: true,
  },
  async (req: {
    keyId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ key: ApiKeyView; secret: string; revoked: ApiKeyView }> =>
    guard(async () => {
      const a = manager();
      await confirmedForKeyMint(a);
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "identity_idempotency_key_is_required",
          "Idempotency-Key is required",
        );
      let oldUuid: string;
      try {
        oldUuid = fromPublicId("apiKey", req.keyId);
      } catch {
        throw coded.notFound("identity_api_key_not_found", "API key not found");
      }
      const secret = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
      const newId = uuidv7();
      const { fresh, old } = await withTenant(await getOrm(), a, async (em) => {
        const [dupe] = await em.execute<{ id: string }[]>(
          `SELECT id FROM api_keys WHERE idempotency_key = ?`,
          [req.idempotencyKey],
        );
        if (dupe) {
          // A retry after a failed audit publish: re-publish the entries (same idempotency keys).
          const [again] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [dupe.id]);
          const [was] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [oldUuid]);
          if (again && was) await auditRotated(a, was.id, was.name, again, req.idempotencyKey);
          throw coded.alreadyExists(
            "identity_this_key_was_already_rotated",
            "This key was already rotated and its new secret shown once. Rotate again if it was lost.",
          );
        }
        const [current] = await em.execute<
          {
            created_by: string;
            name: string;
            access: ApiKeyAccess;
            scope_path: string | null;
            permissions: ApiKeyPermissions | null;
            expires_at: Date | null;
            revoked_at: Date | null;
          }[]
        >(
          `SELECT created_by, name, access, scope_path, permissions, expires_at, revoked_at
             FROM api_keys WHERE id = ? FOR UPDATE`,
          [oldUuid],
        );
        if (!current) throw coded.notFound("identity_api_key_not_found", "API key not found");
        // The new secret acts as the creator with the key's grants, so only the creator may
        // have it: another manager could otherwise act as them (createApiKey refuses the same).
        if (current.created_by !== fromPublicId("user", a.userID))
          throw coded.permissionDenied(
            "identity_only_person_who_created_this_key",
            "Only the person who created this key can rotate it. Create a new key for yourself instead.",
          );
        if (current.revoked_at)
          throw coded.failedPrecondition(
            "identity_this_key_is_already_revoked_create",
            "This key is already revoked. Create a new key instead.",
          );
        if (current.expires_at && new Date(current.expires_at).getTime() <= Date.now())
          throw coded.failedPrecondition(
            "identity_this_key_has_expired_create_new",
            "This key has expired. Create a new key with a new expiry instead.",
          );
        await holdCreatorMembership(em, current.created_by);
        await em.execute(`UPDATE api_keys SET revoked_at = now(), revoked_by = ? WHERE id = ?`, [
          fromPublicId("user", a.userID),
          oldUuid,
        ]);
        await em.execute(
          `INSERT INTO api_keys (id, tenant_id, created_by, name, prefix, key_hash, access,
             idempotency_key, scope_path, permissions, expires_at)
           VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?,
             ?, ?::jsonb, ?)`,
          [
            newId,
            current.created_by,
            current.name,
            secret.slice(0, API_KEY_PREFIX.length + 6),
            hashOf(secret),
            current.access,
            req.idempotencyKey,
            current.scope_path,
            current.permissions ? JSON.stringify(current.permissions) : null,
            current.expires_at,
          ],
        );
        const [n] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [newId]);
        const [o] = await em.execute<Row[]>(`${SELECT} WHERE k.id = ?`, [oldUuid]);
        return { fresh: n!, old: o! };
      });
      // Two entries from the audit catalogue: the old key revoked, the new one created.
      await auditRotated(a, old.id, old.name, fresh, req.idempotencyKey);
      return { key: view(fresh), secret, revoked: view(old) };
    }),
);
