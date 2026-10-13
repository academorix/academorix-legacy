import { createHash } from "node:crypto";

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
}

/**
 * The authHandler's lookup: the live key with this exact secret, or null. Stamps
 * `last_used_at` at most once a minute. The transaction can see only the row whose hash it set.
 */
export async function resolveApiKey(secret: string): Promise<ResolvedApiKey | null> {
  if (!secret.startsWith(API_KEY_PREFIX) || secret.length > 128) return null;
  const hash = hashOf(secret);
  const orm = await getOrm();
  return orm.em.fork({ clear: true }).transactional(async (em) => {
    await em.execute("select set_config('app.api_key_hash', ?, true)", [hash]);
    const [r] = await em.execute<
      { tenant_id: string; created_by: string; access: ApiKeyAccess; name: string | null }[]
    >(
      `SELECT k.tenant_id, k.created_by, k.access, u.name
         FROM api_keys k LEFT JOIN "user" u ON u.id = k.created_by
        WHERE k.key_hash = ? AND k.revoked_at IS NULL`,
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
    };
  });
}
