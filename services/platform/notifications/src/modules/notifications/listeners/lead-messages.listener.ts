import { createHash } from "node:crypto";

import { withTenant } from "@academorix/db";
import { emailLocale, renderEmail } from "@academorix/emails";
import { info } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { identity } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import {
  leadMessageRequested,
  type LeadMessageRequestedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import { sendEmail, type SendOutcome } from "../services/channels.service";
import { academyOf, emailAcademy, smsCallbackUrl } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { isE164 } from "../../providers/services/sms.service";
import { smsProvider } from "../../providers/functions/registry.function";
import { credentialsFor, loadSmsConfig } from "../services/sms-config.service";
import { textSuppressed } from "../services/text-suppressions.service";
import { callbackDataFor, sendWhatsApp } from "../../whatsapp/services/whatsapp-send.service";
import { oneClickUrl } from "../../../../../service-kit/fragment-link";

/*
 * `people.lead-message-requested` → the CRM "Message leads" email (`lead-message` template,
 * academy frame). Consent is decided where the message is written: `messageLeads` publishes
 * only the leads `contactBlocker` lets through for the purpose (marketing needs a recorded
 * opt-in; a closed lead gets no service mail), so every recipient here may be emailed.
 * SMS goes through the academy's verified provider (sms-config.ts; not set up = skipped). WhatsApp goes through Academorix's WhatsApp number (whatsapp.ts: the approved template, or a
 * session text when the lead wrote within 24 h; a STOP from the number skips it); a lead
 * without a valid mobile number is skipped. Email carries the academy's reply-to, and
 * marketing email the signed one-click unsubscribe link people put on the recipient. Leads have no account: no inbox row,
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
  const academy = await academyOf(m.tenantId);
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
          text: m.body,
          academyName: academy.name,
          locale: academy.defaultLocale,
          callbackData: callbackDataFor(m.tenantId, null),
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
      const cfg = await loadSmsConfig(em);
      const creds = cfg?.status === "verified" ? await credentialsFor(em, m.tenantId, cfg) : null;
      for (const r of m.recipients) {
        const to = r.phone?.replace(/[\s()-]/g, "") ?? "";
        // Not set up / unverified / no credentials: skipped, like every other SMS path.
        if (!cfg || !creds || !isE164(to)) {
          result.skipped++;
          continue;
        }
        // A number on the suppression list replied STOP to this academy (ACA-2203).
        if (await textSuppressed(em, "sms", to)) {
          result.skipped++;
          continue;
        }
        try {
          await smsProvider(cfg.provider).send(
            {
              to,
              from: cfg.sender,
              body: m.body,
              idempotencyKey: createHash("sha256")
                .update(`${m.dedupeKey}:${r.leadId}`)
                .digest("hex"),
              statusCallbackUrl: smsCallbackUrl(cfg.provider, m.tenantId),
            },
            creds,
          );
          result.sent++;
        } catch {
          result.failed++;
        }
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
      academy: emailAcademy(academy),
      recipientName: r.name,
      purpose: m.purpose,
      body: m.body,
      senderName: sender,
      unsubscribeUrl: m.purpose === "marketing" ? (r.unsubscribeUrl ?? null) : null,
      locale,
    });
    const unsubscribe = m.purpose === "marketing" ? r.unsubscribeUrl : null;
    let out: SendOutcome;
    try {
      out = await sendEmail({
        to: r.email,
        ...mail,
        idempotencyKey: createHash("sha256").update(`${m.dedupeKey}:${r.leadId}`).digest("hex"),
        fromName: academy.fromName ?? null,
        sender: "academy",
        // A lead's reply reaches the academy, not the no-reply sender (spec 057 V.7).
        replyTo: academy.replyTo ?? null,
        // RFC 8058 one-click unsubscribe on marketing mail (11.15).
        headers: unsubscribe
          ? {
              // The emailed link keeps its token in the fragment; the one-click POST can't send a
              // fragment, so the header carries it in the query (trace leak f2, fragment-link.ts).
              "List-Unsubscribe": `<${oneClickUrl(unsubscribe)}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            }
          : undefined,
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
