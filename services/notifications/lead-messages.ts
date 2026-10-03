import { createHash } from "node:crypto";

import { emailLocale, renderEmail } from "@academorix/emails";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { identity } from "~encore/clients";

import { authAs } from "../lib/synthetic-auth";
import { leadMessageRequested, type LeadMessageRequestedV1 } from "../people/events";
import { sendEmail, sendStub, type SendOutcome } from "./channels";
import { academyOf } from "./core";

/*
 * `people.lead-message-requested` → the CRM "Message leads" email (`lead-message` template,
 * academy frame). Consent is decided where the message is written: `messageLeads` publishes
 * only the leads `contactBlocker` lets through for the purpose (marketing needs a recorded
 * opt-in; a closed lead gets no service mail), so every recipient here may be emailed.
 * WhatsApp is not available yet (the channel stub skips). Leads have no account: no inbox row,
 * no preferences; the lead's activity log in people is the record. Redelivery-safe: one Resend
 * idempotency key per (message, lead). Never logs an address or the body.
 */

export interface LeadMessageResult {
  sent: number;
  skipped: number;
  failed: number;
}

/** Handler of `notifications-lead-messages` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onLeadMessage(m: LeadMessageRequestedV1): Promise<LeadMessageResult> {
  const result: LeadMessageResult = { sent: 0, skipped: 0, failed: 0 };
  if (m.version !== 1) return result;
  if (m.channel !== "email") {
    const out = await sendStub("whatsapp");
    result.skipped = m.recipients.length;
    log.info("lead message not sent: channel unavailable", {
      channel: m.channel,
      recipients: m.recipients.length,
      status: out.status,
    });
    return result;
  }
  const academy = await academyOf(m.tenantId);
  const sender = await identity
    .contacts(
      { userIds: [m.sentByUserId] },
      { authData: authAs({ tenantID: m.tenantId, name: "Notifications" }) },
    )
    .then((r) => r.contacts[0]?.name ?? null)
    .catch(() => null);
  const locale = emailLocale(academy.defaultLocale);
  for (const r of m.recipients) {
    if (!r.email) {
      result.skipped++;
      continue;
    }
    const mail = await renderEmail("lead-message", {
      academy: { name: academy.name, logoUrl: academy.logoUrl },
      recipientName: r.name,
      purpose: m.purpose,
      body: m.body,
      senderName: sender,
      locale,
    });
    let out: SendOutcome;
    try {
      out = await sendEmail({
        to: r.email,
        ...mail,
        idempotencyKey: createHash("sha256").update(`${m.dedupeKey}:${r.leadId}`).digest("hex"),
      });
    } catch {
      out = { status: "failed", error: "send threw" };
    }
    if (out.status === "sent") result.sent++;
    else if (out.status === "skipped") result.skipped++;
    else result.failed++;
  }
  log.info("lead message handled", { tenant: m.tenantId, purpose: m.purpose, ...result });
  return result;
}

export const _leadMessages = new Subscription(leadMessageRequested, "notifications-lead-messages", {
  handler: async (m) => {
    await onLeadMessage(m);
  },
});
