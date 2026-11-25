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
 *            the per-number contact rows of the numbers their SMS / WhatsApp went to
 *            (`sms_contacts` after a START; `whatsapp_contacts`: the 24-hour window), found
 *            through their deliveries' `to_hash` before it is cleared, unless the row carries a
 *            STOP or the hash is also on another member's delivery in that academy (a shared
 *            number: its window belongs to that member as well);
 *   KEPT     every STOP (`opted_out_at` set, SMS or WhatsApp). A number can be shared with a
 *            member who has no delivery carrying its hash yet (never texted, or added later), so
 *            the delivery log cannot prove a STOP was the erased member's alone, and dropping it
 *            would text someone who said STOP (ACA-1681). Whether erasure may ever drop a STOP
 *            waits for a privacy ruling; and the inbox and the delivery log rows (titles may
 *            name a child; the delivery log is the academy's record): reported for a decision,
 *            not changed here;
 *   CLEARED  the SHA-256 of the number or address a message went to (`deliveries.to_hash`) on
 *            their deliveries — the delivery rows themselves stay (the academy's delivery log).
 * Idempotent: a redelivery changes nothing. Counts only are logged on failure, never values.
 * Where something changed, one `notifications_member.erased` audit event (ids and counts only) is
 * published inside the academy's transaction, before it commits, with a stable dedupeKey: a failed
 * publish rolls the change back for the redelivery to redo.
 */
export async function onAccountErased(msg: AccountErasedV1): Promise<{
  devices: number;
  hashes: number;
  consents: number;
  smsContacts: number;
  whatsappContacts: number;
}> {
  const out = { devices: 0, hashes: 0, consents: 0, smsContacts: 0, whatsappContacts: 0 };
  if (msg.version !== 1) return out;
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  for (const tenantID of await knownTenants()) {
    try {
      await withTenant(orm, { tenantID }, async (em) => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string, params: string[] = [t, u]): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              params,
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
        // Before the hashes are cleared: they are the only link from the member to these rows.
        const contacts = (table: "sms_contacts" | "whatsapp_contacts") =>
          n(
            `DELETE FROM ${table} c
              WHERE c.tenant_id = ?::uuid
                AND c.opted_out_at IS NULL
                AND c.to_hash IN (
                  SELECT d.to_hash FROM deliveries d
                   WHERE d.tenant_id = c.tenant_id AND d.recipient_user_id = ?::uuid
                     AND d.channel IN ('sms', 'whatsapp') AND d.to_hash IS NOT NULL)
                AND NOT EXISTS (
                  SELECT 1 FROM deliveries o
                   WHERE o.tenant_id = c.tenant_id AND o.to_hash = c.to_hash
                     AND o.recipient_user_id <> ?::uuid)`,
            [t, u, u],
          );
        const smsContacts = await contacts("sms_contacts");
        const whatsappContacts = await contacts("whatsapp_contacts");
        out.smsContacts += smsContacts;
        out.whatsappContacts += whatsappContacts;
        const hashes = await n(
          `UPDATE deliveries SET to_hash = NULL
            WHERE tenant_id = ?::uuid AND recipient_user_id = ?::uuid AND to_hash IS NOT NULL`,
        );
        out.hashes += hashes;
        if (devices + consents + hashes + smsContacts + whatsappContacts > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "notifications_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "pushDevicesDeleted", after: devices, class: "internal" },
              { field: "marketingConsentCopiesDeleted", after: consents, class: "internal" },
              { field: "deliveryHashesCleared", after: hashes, class: "internal" },
              { field: "smsContactsDeleted", after: smsContacts, class: "internal" },
              { field: "whatsappContactsDeleted", after: whatsappContacts, class: "internal" },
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
