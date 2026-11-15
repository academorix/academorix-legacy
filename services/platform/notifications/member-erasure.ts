import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { accountErased, type AccountErasedV1 } from "../identity/events";
import { recordSystemAudit } from "./audit-publish";
import { knownTenants } from "./core";
import { getOrm } from "./orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), in every academy:
 *   DELETED  their push device tokens (`push_devices`: Expo tokens and browser subscriptions),
 *            the read-model copy of their marketing consents (`marketing_consents`; the ledger of
 *            decisions is marketing's own append-only record and stays);
 *   CLEARED  the SHA-256 of the number an SMS / WhatsApp went to (`deliveries.to_hash`) on their
 *            deliveries — the delivery rows themselves stay (the academy's delivery log).
 *   KEPT     the inbox and the delivery log rows (titles may name a child; the delivery log is
 *            the academy's record): reported for a decision, not changed here.
 * Idempotent: a redelivery changes nothing. Counts only are logged on failure, never values.
 * Where something changed, one `notifications_member.erased` audit event (ids and counts only) is
 * published inside the academy's transaction, before it commits, with a stable dedupeKey: a failed
 * publish rolls the change back for the redelivery to redo.
 */
export async function onAccountErased(
  msg: AccountErasedV1,
): Promise<{ devices: number; hashes: number; consents: number }> {
  const out = { devices: 0, hashes: 0, consents: 0 };
  if (msg.version !== 1) return out;
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  for (const tenantID of await knownTenants()) {
    try {
      await withTenant(orm, { tenantID }, async (em) => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              [t, u],
            )
          )[0]?.n ?? 0;
        const devices = await n(
          `DELETE FROM push_devices WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
        );
        const consents = await n(
          `DELETE FROM marketing_consents WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
        );
        out.devices += devices;
        out.consents += consents;
        const hashes = await n(
          `UPDATE deliveries SET to_hash = NULL
            WHERE tenant_id = ?::uuid AND recipient_user_id = ?::uuid AND to_hash IS NOT NULL`,
        );
        out.hashes += hashes;
        if (devices + consents + hashes > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "notifications_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "pushDevicesDeleted", after: devices, class: "internal" },
              { field: "marketingConsentCopiesDeleted", after: consents, class: "internal" },
              { field: "deliveryHashesCleared", after: hashes, class: "internal" },
            ],
            dedupeKey: `notifications.erased:${tenantID}:${msg.userId}`,
          });
      });
    } catch (e) {
      logError("notifications member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return out;
}

export const _accountErased = new Subscription(accountErased, "notifications-account-erased", {
  handler: async (msg) => {
    await onAccountErased(msg);
  },
});
