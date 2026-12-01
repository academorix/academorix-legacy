import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { ERASED } from "../services/contact-members.service";
import { knownTenants } from "../services/core.service";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), in every academy:
 *   MARKED   the member as erased (`erased_members`: user id and time). From then on nothing is
 *            sent to them: the dispatcher, the digest sender and the WhatsApp fallback skip them,
 *            and a delivery written for them keeps no number hash or provider message id (the
 *            `deliveries_forget_erased` trigger, migration 23);
 *   LOCKED   their delivery rows first (FOR UPDATE), so a send in flight finishes before this
 *            and what it wrote is cleared below (the queued-delivery race, ACA-2211);
 *   CANCELLED their deliveries not yet sent (queued, claimed, or failed with a retry due): skipped
 *            with "recipient erased";
 *   DELETED  their push device tokens (`push_devices`: Expo tokens and browser subscriptions),
 *            the read-model copy of their marketing consents (`marketing_consents`; the ledger of
 *            decisions is marketing's own append-only record and stays);
 *            the per-number contact rows of the numbers they were texted at (`sms_contacts`;
 *            `whatsapp_contacts`: the 24-hour window), found through their deliveries' `to_hash`
 *            and their `contact_members` links (a WhatsApp send that fell back to email, a test
 *            send to themself) before both go, on either channel, unless the hash is also another
 *            member's (their delivery or link) in that academy (a shared number's row belongs to
 *            that member as well) or the row carries a STOP that is not on the suppression list;
 *            a STOP row that is listed goes too: the list holds the STOP (ACA-2203);
 *            their `contact_members` links;
 *   KEPT     the suppression list (`text_suppressions`, ACA-2203): per academy and channel, an
 *            HMAC of the number and the opt-out time, with no member link, so it is not the
 *            member's data to find and it is never changed by an erasure; only a START from the
 *            number removes an entry. A STOP recorded before the list existed (not listed: its
 *            number was never kept, so no HMAC can be made) stays on its contact row with its
 *            WhatsApp window cleared (`stopWindowsCleared`), until START; a number can be shared
 *            with a member the delivery log doesn't show, and dropping a STOP would message
 *            someone who said STOP (ACA-1681). Every email suppression
 *            (`email_suppressions.to_hash`, a hard bounce or complaint) stays: it is the record
 *            that the address must not be emailed. And the inbox and the delivery log rows
 *            (titles may name a child; the delivery log is the academy's record): reported for a
 *            decision, not changed here;
 *   CLEARED  on their deliveries, the SHA-256 of the number or address a message went to
 *            (`to_hash`) and the provider's message id (`provider_ref`, outside the inbox; it
 *            finds the number or address at the provider) — the delivery rows themselves stay.
 * Not reached: a lead's WhatsApp window (lead messages): leads have no account, so no link to a
 * member is kept for them.
 * Idempotent: a redelivery changes nothing. Counts only are logged on failure, never values.
 * Where something changed, one `notifications_member.erased` audit event (ids and counts only) is
 * published inside the academy's transaction, before it commits, with a stable dedupeKey: a failed
 * publish rolls the change back for the redelivery to redo.
 */
export async function onAccountErased(msg: AccountErasedV1): Promise<{
  devices: number;
  hashes: number;
  providerRefs: number;
  cancelled: number;
  consents: number;
  smsContacts: number;
  whatsappContacts: number;
  stopWindowsCleared: number;
  contactLinks: number;
}> {
  const out = {
    devices: 0,
    hashes: 0,
    providerRefs: 0,
    cancelled: 0,
    consents: 0,
    smsContacts: 0,
    whatsappContacts: 0,
    stopWindowsCleared: 0,
    contactLinks: 0,
  };
  if (msg.version !== 1) return out;
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  for (const tenantID of await knownTenants()) {
    try {
      await withTenant(orm, { tenantID }, async (em) => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string, params: unknown[] = [t, u]): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              params,
            )
          )[0]?.n ?? 0;
        // The mark first (a send committing after this transaction sees it), then the lock (a send
        // in flight commits first, and its hash is cleared below).
        await em.execute(
          `INSERT INTO erased_members (tenant_id, user_id, erased_at) VALUES (?::uuid, ?::uuid, now())
           ON CONFLICT (tenant_id, user_id) DO NOTHING`,
          [t, u],
        );
        await em.execute(
          `SELECT 1 FROM deliveries WHERE tenant_id = ?::uuid AND recipient_user_id = ?::uuid ORDER BY id FOR UPDATE`,
          [t, u],
        );
        const cancelled = await n(
          `UPDATE deliveries
              SET status = 'skipped', last_error = ?, next_retry_at = NULL, updated_at = now(),
                  attempts = attempts || jsonb_build_array(jsonb_build_object(
                    'at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                    'status', 'skipped', 'error', ?::text))
            WHERE tenant_id = ?::uuid AND recipient_user_id = ?::uuid
              AND (status IN ('queued', 'sending') OR (status = 'failed' AND next_retry_at IS NOT NULL))`,
          [ERASED, ERASED, t, u],
        );
        const devices = await n(
          `DELETE FROM push_devices WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
        );
        const consents = await n(
          `DELETE FROM marketing_consents WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
        );
        // Before the hashes and links go: they are the only way from the member to these rows.
        // The member's own numbers, not shared with another member in this academy.
        const mine = `c.tenant_id = ?::uuid
                AND c.to_hash IN (
                  SELECT d.to_hash FROM deliveries d
                   WHERE d.tenant_id = c.tenant_id AND d.recipient_user_id = ?::uuid
                     AND d.channel IN ('sms', 'whatsapp') AND d.to_hash IS NOT NULL
                  UNION
                  SELECT l.to_hash FROM contact_members l
                   WHERE l.tenant_id = c.tenant_id AND l.user_id = ?::uuid)
                AND NOT EXISTS (
                  SELECT 1 FROM deliveries o
                   WHERE o.tenant_id = c.tenant_id AND o.to_hash = c.to_hash
                     AND o.recipient_user_id <> ?::uuid)
                AND NOT EXISTS (
                  SELECT 1 FROM contact_members o
                   WHERE o.tenant_id = c.tenant_id AND o.to_hash = c.to_hash
                     AND o.user_id <> ?::uuid)`;
        // A STOP row goes only when the STOP is on the suppression list (ACA-2203).
        const contacts = (table: "sms_contacts" | "whatsapp_contacts") =>
          n(
            `DELETE FROM ${table} c
              WHERE (c.opted_out_at IS NULL OR c.suppression_listed) AND ${mine}`,
            [t, u, u, u, u],
          );
        // An unlisted STOP (recorded before the list) stays; its window is the member's activity.
        const stopWindowsCleared = await n(
          `UPDATE whatsapp_contacts c SET last_inbound_at = NULL, last_outbound_at = NULL
            WHERE c.opted_out_at IS NOT NULL AND NOT c.suppression_listed
              AND (c.last_inbound_at IS NOT NULL OR c.last_outbound_at IS NOT NULL)
              AND ${mine}`,
          [t, u, u, u, u],
        );
        const smsContacts = await contacts("sms_contacts");
        const whatsappContacts = await contacts("whatsapp_contacts");
        const contactLinks = await n(
          `DELETE FROM contact_members WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
        );
        // Hash and provider id in one statement, each counted from the row as it was: the
        // `deliveries_forget_erased` trigger (the member is marked above) clears both on any update
        // of either, so two updates in a row would count the second as nothing changed.
        const [cleared] = await em.execute<{ hashes: number; refs: number }[]>(
          `WITH d AS (
             UPDATE deliveries x
                SET to_hash = NULL,
                    provider_ref = CASE WHEN x.channel <> 'in_app' THEN NULL ELSE x.provider_ref END
               FROM (SELECT id, to_hash IS NOT NULL AS h,
                            channel <> 'in_app' AND provider_ref IS NOT NULL AS r
                       FROM deliveries
                      WHERE tenant_id = ?::uuid AND recipient_user_id = ?::uuid) o
              WHERE x.id = o.id AND x.tenant_id = ?::uuid AND (o.h OR o.r)
             RETURNING o.h, o.r)
           SELECT (count(*) FILTER (WHERE h))::int AS hashes,
                  (count(*) FILTER (WHERE r))::int AS refs
             FROM d`,
          [t, u, t],
        );
        const hashes = cleared?.hashes ?? 0;
        const providerRefs = cleared?.refs ?? 0;
        out.devices += devices;
        out.consents += consents;
        out.cancelled += cancelled;
        out.smsContacts += smsContacts;
        out.whatsappContacts += whatsappContacts;
        out.stopWindowsCleared += stopWindowsCleared;
        out.contactLinks += contactLinks;
        out.hashes += hashes;
        out.providerRefs += providerRefs;
        const changed =
          devices +
          consents +
          cancelled +
          hashes +
          providerRefs +
          smsContacts +
          whatsappContacts +
          stopWindowsCleared +
          contactLinks;
        if (changed > 0)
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
              { field: "stopWindowsCleared", after: stopWindowsCleared, class: "internal" },
              { field: "deliveryProviderRefsCleared", after: providerRefs, class: "internal" },
              { field: "deliveriesCancelled", after: cancelled, class: "internal" },
              { field: "contactLinksDeleted", after: contactLinks, class: "internal" },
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
    await alertOnLastAttempt("notifications-account-erased", msg.userId, () =>
      onAccountErased(msg),
    );
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
