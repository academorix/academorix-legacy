import { createHash } from "node:crypto";

import { smsOptOutLine } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { emailLocale, renderEmail } from "@academorix/emails";
import { info } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { identity } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import { leadMessageRequested, type LeadMessageRequestedV1 } from "../../academy/people/events";
import { sendEmail, type SendOutcome } from "./channels";
import { academyOf, sendSmsText } from "./core";
import { getOrm } from "./orm";
import { isE164 } from "./providers/sms";
import { callbackDataFor, sendWhatsApp } from "./whatsapp-send";

/*
 * `people.lead-message-requested` → the CRM "Message leads" email (`lead-message` template,
 * academy frame). Consent is decided where the message is written: `messageLeads` publishes
 * only the leads `contactBlocker` lets through for the purpose (marketing needs a recorded
 * opt-in; a closed lead gets no service mail), so every recipient here may be emailed.
 * SMS goes through the academy's verified provider (core.ts `sendSmsText`: not set up or paused
 * = skipped). WhatsApp goes through Academorix's WhatsApp number (whatsapp.ts: the approved
 * template — the marketing one for a marketing purpose — or a session text when the lead wrote
 * within 24 h; a STOP from the number skips it); a lead without a valid mobile number is skipped.
 * Leads have no account: no inbox row, no preferences; the lead's activity log in people is the
 * record. Redelivery-safe: one provider idempotency key per (message, lead). Never logs an address or the body.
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
  const academy = await academyOf(m.tenantId);
  // A promotional text carries its opt-out line (6.2): a STOP back is honoured below
  // (WhatsApp: whatsapp_contacts; SMS: sms_opt_outs).
  const text =
    m.purpose === "marketing"
      ? `${m.body}\n${smsOptOutLine(emailLocale(academy.defaultLocale))}`
      : m.body;
  if (m.channel === "whatsapp") {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: m.tenantId }, async (em) => {
      for (const r of m.recipients) {
        const to = r.phone?.replace(/[\s()-]/g, "") ?? "";
        if (!isE164(to)) {
          result.skipped++;
          continue;
        }
        const { outcome } = await sendWhatsApp(em, {
          to,
          text,
          academyName: academy.name,
          locale: academy.defaultLocale,
          callbackData: callbackDataFor(m.tenantId, null),
          purpose: m.purpose === "marketing" ? "marketing" : "utility",
        });
        if (outcome.status === "sent") result.sent++;
        else if (outcome.status === "skipped") result.skipped++;
        else result.failed++;
      }
    });
    info("lead message handled", { tenant: m.tenantId, purpose: m.purpose, ...result });
    return result;
  }
  if (m.channel === "sms") {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: m.tenantId }, async (em) => {
      for (const r of m.recipients) {
        const to = r.phone?.replace(/[\s()-]/g, "") ?? "";
        if (!isE164(to)) {
          result.skipped++;
          continue;
        }
        // The academy's verified provider; not set up / paused ⇒ skipped, a BYO auth failure
        // pauses it and tells the admin (core.ts `sendSmsText`, same as every SMS path).
        const { outcome } = await sendSmsText(em, m.tenantId, {
          to,
          body: text,
          idempotencyKey: createHash("sha256").update(`${m.dedupeKey}:${r.leadId}`).digest("hex"),
          honourOptOut: true,
        });
        if (outcome.status === "sent") result.sent++;
        else if (outcome.status === "skipped") result.skipped++;
        else result.failed++;
      }
    });
    info("lead message handled", { tenant: m.tenantId, purpose: m.purpose, ...result });
    return result;
  }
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
  info("lead message handled", { tenant: m.tenantId, purpose: m.purpose, ...result });
  return result;
}

export const _leadMessages = new Subscription(leadMessageRequested, "notifications-lead-messages", {
  handler: async (m) => {
    await onLeadMessage(m);
  },
});
