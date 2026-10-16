import { newPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { sendEmail, sendPush, type SendOutcome } from "./channels";
import { academyOf, callbackDataFor, emailRecipient, phoneOf, smsCallbackUrl } from "./core";
import { PushDeviceRow } from "./entities";
import { getOrm } from "./orm";
import { smsProvider } from "./providers/registry";
import { ProviderError } from "./providers/sms";
import { credentialsFor, loadSmsConfig } from "./sms-config";
import { sendWhatsApp } from "./whatsapp-send";

/*
 * Backlog 13.8 — Settings → Notifications "Send a test": one message on one channel to the
 * CALLER only. The address, number and devices come from the caller's own session (never from
 * the request), so this cannot be used to message anybody else. Not a delivery: nothing is
 * written to the delivery log and no consent or preference layer applies to the caller's own
 * test. Gated by `notifications.settings.edit`.
 */

export type TestSendChannel = "email" | "sms" | "whatsapp" | "push";
const TEST_SEND_CHANNELS: readonly TestSendChannel[] = ["email", "sms", "whatsapp", "push"];

export interface TestSendWire {
  idempotencyKey: Header<"Idempotency-Key">;
  channel: string;
}

export interface TestSendResultWire {
  channel: TestSendChannel;
  status: "sent" | "skipped" | "failed";
  /** Why it was not sent; null when sent. Never carries a number, address or token. */
  note: string | null;
}

const skipped = (channel: TestSendChannel, note: string): TestSendResultWire => ({
  channel,
  status: "skipped",
  note,
});

const fromOutcome = (channel: TestSendChannel, o: SendOutcome): TestSendResultWire =>
  o.status === "sent"
    ? { channel, status: "sent", note: null }
    : {
        channel,
        status: o.status === "failed" ? "failed" : "skipped",
        note: o.status === "bounced" ? "The provider refused this recipient" : o.error.slice(0, 120),
      };

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** `POST /notifications/admin/test-send` — one test message on `channel` to the caller. */
export const sendChannelTest = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/admin/test-send" },
  async (req: TestSendWire): Promise<TestSendResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "notifications.settings.edit", null);
      const channel = TEST_SEND_CHANNELS.find((c) => c === req.channel);
      if (!channel) throw APIError.invalidArgument("Unknown channel");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "channelTest", key: req.idempotencyKey },
        async (): Promise<TestSendResultWire> => {
          const academy = await academyOf(a.tenantID);
          const text = `[Test] ${academy.name}: this is a test message from Academorix.`;
          const key = `test:${newPublicId("event")}`;
          const tenantOnly = { tenantID: a.tenantID };

          if (channel === "email") {
            const c = await emailRecipient(a.tenantID, a.userID, academy);
            if (!c) return skipped(channel, "No email address on your account");
            return fromOutcome(
              channel,
              await sendEmail({
                to: c.email,
                subject: `[Test] ${academy.name}`,
                html: `<p>${escapeHtml(text)}</p>`,
                text,
                idempotencyKey: key,
              }),
            );
          }

          if (channel === "push") {
            const devices = await withTenant(await getOrm(), tenantOnly, (em) =>
              em.find(PushDeviceRow, { userId: a.userID as never, revokedAt: null }),
            );
            if (devices.length === 0) return skipped(channel, "No device with notifications on");
            return fromOutcome(
              channel,
              await sendPush({
                tokens: devices.map((d) => d.token),
                title: `[Test] ${academy.name}`,
                body: text,
                data: { deepLink: null },
              }),
            );
          }

          const to = await phoneOf(a.tenantID, a.userID);
          if (!to) return skipped(channel, "No mobile number on your profile");

          if (channel === "whatsapp")
            return withTenant(await getOrm(), tenantOnly, async (em) =>
              fromOutcome(
                channel,
                (
                  await sendWhatsApp(em, {
                    to,
                    text,
                    academyName: academy.name,
                    locale: academy.defaultLocale,
                    callbackData: callbackDataFor(a.tenantID, null),
                  })
                ).outcome,
              ),
            );

          return withTenant(await getOrm(), tenantOnly, async (em) => {
            const cfg = await loadSmsConfig(em);
            const creds =
              cfg?.status === "verified" ? await credentialsFor(em, a.tenantID, cfg) : null;
            if (!cfg || !creds) return skipped(channel, "SMS isn't set up yet");
            try {
              await smsProvider(cfg.provider).send(
                {
                  to,
                  from: cfg.sender,
                  body: text,
                  idempotencyKey: key,
                  statusCallbackUrl: smsCallbackUrl(cfg.provider, a.tenantID),
                },
                creds,
              );
              return { channel, status: "sent", note: null };
            } catch (e) {
              return {
                channel,
                status: "failed",
                note: e instanceof ProviderError ? e.providerCode : "SMS not sent",
              };
            }
          });
        },
      );
    }),
);
