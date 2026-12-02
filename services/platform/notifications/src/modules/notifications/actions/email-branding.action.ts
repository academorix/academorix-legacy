import { newPublicId } from "@academorix/db";
import {
  BRANDING_PREVIEW_TEMPLATES,
  emailLocale,
  renderBrandingPreview,
  type BrandingPreviewTemplate,
} from "@academorix/emails";
import { api, type Header, type Query } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { sendEmail } from "../services/channels.service";
import { academyOf, emailAcademy, emailRecipient } from "../services/core.service";
import type { TestSendResultWire } from "./marketing-bridge.action";
import { gate } from "./gate";

/*
 * #65: Settings → Notifications → Email branding. The academy sees its own emails (sign-in link,
 * invite, reset, verify, invoice, receipt, reminder) rendered in its frame — logo pair, colours,
 * footer contact — from tenancy's branding read for the CALLER's academy (never a request
 * field), filled with sample content only. A test send goes to the caller's own address.
 */

export interface EmailBrandingPreviewWire {
  template: string;
  locale: string;
  subject: string;
  html: string;
}

function templateOf(raw: string): BrandingPreviewTemplate {
  if (!(BRANDING_PREVIEW_TEMPLATES as readonly string[]).includes(raw))
    throw coded.invalidArgument("notifications_unknown_email", `unknown email ${raw}`);
  return raw as BrandingPreviewTemplate;
}

/** `GET /notifications/admin/email-branding/preview` — one sample email in the academy's frame. */
export const emailBrandingPreview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/email-branding/preview",
  },
  async (req: {
    template: Query<string>;
    locale?: Query<string>;
  }): Promise<EmailBrandingPreviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "console.access", null);
      const template = templateOf(req.template);
      const academy = await academyOf(a.tenantID);
      const locale = emailLocale(req.locale || academy.defaultLocale);
      const mail = await renderBrandingPreview(template, emailAcademy(academy), locale);
      return { template, locale, subject: mail.subject, html: mail.html };
    }),
);

/** `POST /notifications/admin/email-branding/test-send` — that sample email, to yourself. */
export const sendEmailBrandingTest = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/admin/email-branding/test-send",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    template: string;
    locale?: string;
  }): Promise<TestSendResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.settings.edit", null);
      const template = templateOf(req.template);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "emailBrandingTest",
          key: req.idempotencyKey,
        },
        async (): Promise<TestSendResultWire> => {
          const academy = await academyOf(a.tenantID);
          const to = await emailRecipient(a.tenantID, a.userID, academy);
          if (!to)
            return {
              channel: "email",
              status: "skipped",
              note: "No email address on your account here",
            };
          const locale = emailLocale(req.locale || to.locale);
          const mail = await renderBrandingPreview(template, emailAcademy(academy), locale);
          const out = await sendEmail({
            to: to.email,
            ...mail,
            subject: `[Test] ${mail.subject}`,
            idempotencyKey: `brand-test:${newPublicId("event")}`,
            fromName: academy.fromName ?? academy.name,
            sender: "academy",
            replyTo: academy.replyTo ?? null,
          });
          return out.status === "sent"
            ? { channel: "email", status: "sent", note: null }
            : {
                channel: "email",
                status: out.status === "skipped" ? "skipped" : "failed",
                note: "Email not sent",
              };
        },
      );
    }),
);
