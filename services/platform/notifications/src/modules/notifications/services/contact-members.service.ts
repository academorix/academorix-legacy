import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * Which member a number was texted for, and whether a member's account was erased (ACA-2211,
 * migration 23). Both run inside withTenant: the academy is the session's, never an argument.
 *
 * `contact_members` keeps the SHA-256 of the number (unsalted, so linkable to the number) per
 * (channel, member). Member erasure reads it with the delivery hashes to find the member's SMS /
 * WhatsApp contact rows, including those a delivery row no longer shows (a WhatsApp send that
 * fell back to email, a test send to oneself), then deletes the member's links. Never written for
 * a lead: leads have no account and no erasure here.
 */

/** Record that `toHash` was texted on `channel` for the member (`usr_…`); not after their erasure. */
export async function linkContact(
  em: EntityManager,
  channel: "sms" | "whatsapp",
  toHash: string,
  userId: string,
): Promise<void> {
  const u = fromPublicId("user", userId);
  await em.execute(
    `INSERT INTO contact_members (tenant_id, channel, to_hash, user_id, last_at)
     SELECT t.tenant_id, ?, ?, ?::uuid, now()
       FROM (SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid AS tenant_id) t
      WHERE t.tenant_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM erased_members e
                         WHERE e.tenant_id = t.tenant_id AND e.user_id = ?::uuid)
     ON CONFLICT (tenant_id, channel, to_hash, user_id) DO UPDATE SET last_at = EXCLUDED.last_at`,
    [channel, toHash, u, u],
  );
}

/** Has this member's (`usr_…`) account been erased in this academy? Nothing is sent to them then. */
export async function recipientErased(em: EntityManager, userId: string): Promise<boolean> {
  const rows = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM erased_members
      WHERE user_id = ?::uuid AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [fromPublicId("user", userId)],
  );
  return (rows[0]?.n ?? 0) > 0;
}

/**
 * `recipientErased` for several members (`usr_…`) in one read (ACA-2249, the grouped push send):
 * the ones whose account was erased in this academy.
 */
export async function erasedRecipients(
  em: EntityManager,
  userIds: readonly string[],
): Promise<Set<string>> {
  const users = [...new Set(userIds)];
  if (!users.length) return new Set();
  const rows = await em.execute<{ user_id: string }[]>(
    `SELECT DISTINCT user_id::text AS user_id FROM erased_members
      WHERE user_id = ANY(?::uuid[])
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [`{${users.map((u) => fromPublicId("user", u)).join(",")}}`],
  );
  return new Set(rows.map((r) => toPublicId("user", r.user_id)));
}

/** The error a delivery to an erased member is skipped with. */
export const ERASED = "recipient erased";
