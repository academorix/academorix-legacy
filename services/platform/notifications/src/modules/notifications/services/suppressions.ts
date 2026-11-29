import type { EntityManager } from "@mikro-orm/postgresql";

import { sha256Hex } from "@academorix/backend-kit/token-crypto";

/*
 * Email suppression (S.74): addresses Resend reported as a hard bounce or a spam complaint,
 * per academy, kept only as SHA-256 (email-webhooks.ts writes, core.ts checks before a send).
 */

/** The hash an address is suppressed under (lower-cased, trimmed). */
export const emailHash = (address: string) => sha256Hex(address.trim().toLowerCase());

export type SuppressionReason = "hard_bounce" | "complaint";

/** Inside withTenant: why this address must not get an email of this category (null = send). */
export async function emailSuppressed(
  em: EntityManager,
  address: string,
  category: string,
): Promise<SuppressionReason | null> {
  const rows = await em.execute<{ reason: SuppressionReason }[]>(
    `SELECT reason FROM email_suppressions
      WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [emailHash(address)],
  );
  if (rows.some((r) => r.reason === "hard_bounce")) return "hard_bounce";
  if (category === "marketing" && rows.some((r) => r.reason === "complaint")) return "complaint";
  return null;
}
