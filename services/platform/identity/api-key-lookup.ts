import { createHash } from "node:crypto";

import { apiKeyGrants, type ApiKeyPermissions } from "@academorix/iam";

import type { GrantData } from "../../lib/auth-data";
import { toIamGrants } from "../../lib/grants";

import { getOrm } from "./orm";

/*
 * The authHandler's half of academy API keys (api-keys.ts holds the endpoints). Kept apart so
 * auth.ts never imports the endpoints' authz helpers (they import ~encore/auth, a cycle).
 */

export const API_KEY_PREFIX = "amx_";
export type ApiKeyAccess = "read" | "write";

/** SHA-256 of the whole key: the only form the database ever holds. */
export const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");

export interface ResolvedApiKey {
  tenantUuid: string;
  userUuid: string;
  userName: string;
  access: ApiKeyAccess;
  /** The node the key acts within; null = the whole academy. */
  scopePath: string | null;
  /** Group → level; null = a key from before scoped keys (all its creator's grants). */
  permissions: ApiKeyPermissions | null;
}

/**
 * The authHandler's lookup: the live key with this exact secret, or null. Stamps
 * `last_used_at` at most once a minute. The transaction can see only the row whose hash it set.
 * An expired key is treated like a revoked one. So is a key whose creator asked to delete their
 * account (`deletion_requested_at`), was erased (`erased_at`) or no longer exists (inner JOIN):
 * the key acts as its creator, and a deleted account acts nowhere.
 */
export async function resolveApiKey(secret: string): Promise<ResolvedApiKey | null> {
  if (!secret.startsWith(API_KEY_PREFIX) || secret.length > 128) return null;
  const hash = hashOf(secret);
  const orm = await getOrm();
  // guard-queries: global keys resolve before a tenant is known (RLS on app.api_key_hash)
  return orm.em.fork({ clear: true }).transactional(async (em) => {
    await em.execute("select set_config('app.api_key_hash', ?, true)", [hash]);
    const [r] = await em.execute<
      {
        tenant_id: string;
        created_by: string;
        access: ApiKeyAccess;
        name: string | null;
        scope_path: string | null;
        permissions: ApiKeyPermissions | null;
      }[]
    >(
      `SELECT k.tenant_id, k.created_by, k.access, u.name, k.scope_path, k.permissions
         FROM api_keys k JOIN "user" u ON u.id = k.created_by
        WHERE k.key_hash = ? AND k.revoked_at IS NULL
          AND (k.expires_at IS NULL OR k.expires_at > now())
          AND u.deletion_requested_at IS NULL AND u.erased_at IS NULL`,
      [hash],
    );
    if (!r) return null;
    await em.execute(
      `UPDATE api_keys SET last_used_at = now()
        WHERE key_hash = ? AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`,
      [hash],
    );
    return {
      tenantUuid: r.tenant_id,
      userUuid: r.created_by,
      userName: r.name ?? "",
      access: r.access,
      scopePath: r.scope_path,
      permissions: r.permissions,
    };
  });
}

/**
 * The creator's grants as a scoped key may use them (row 20.30): narrowed to the key's scope and
 * permission groups by @academorix/iam. A key from before scoped keys (no permissions) keeps all
 * of them. Returns the grants and the paths they cover, in AuthData's wire shape.
 */
export function grantsForKey(
  userID: string,
  grants: GrantData[],
  grantedPaths: string[],
  key: Pick<ResolvedApiKey, "scopePath" | "permissions">,
): { grants: GrantData[]; grantedPaths: string[] } {
  if (!key.permissions) return { grants, grantedPaths };
  const narrowed = apiKeyGrants(toIamGrants({ userID, grants }), {
    scopePath: key.scopePath,
    permissions: key.permissions,
  }).map((g): GrantData => ({
    id: g.id,
    role: null,
    permission: g.permission ?? null,
    scopePath: g.scopePath,
    conditions: [...(g.conditions ?? [])],
    startsAt: g.startsAt ?? null,
    expiresAt: g.expiresAt ?? null,
  }));
  return { grants: narrowed, grantedPaths: [...new Set(narrowed.map((g) => g.scopePath))] };
}
