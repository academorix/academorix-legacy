import { NOTIFICATION_CHANNELS } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { linkContact } from "../services/contact-members.service";
import { academyOf, phoneOf } from "../services/core.service";
import { testOne, type TestSendResultWire } from "./marketing-bridge.action";
import { getOrm } from "../../../database/orm";
import { sendWhatsApp } from "../../whatsapp/services/whatsapp-send.service";
import { gate } from "./gate";

/*
 * Backlog 13.8: Settings → Notifications "Send test" per channel. The message goes to the CALLER
 * only — their own address, devices and number from their session, never a request field — so a
 * test can't be aimed at anyone else. Keyed by Idempotency-Key, so a double click charges once.
 */

const TITLE = "Test notification";
const BODY = "This is a test message. If you can read it, this channel works.";

/** `POST /notifications/admin/test-send` — one test message on one channel, to yourself. */
export const testNotificationChannel = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/admin/test-send",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    channel: string;
  }): Promise<TestSendResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.settings.edit", null);
      const channel = req.channel;
      if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(channel))
        throw coded.invalidArgument("notifications_unknown_channel", `unknown channel ${channel}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "testChannel",
          key: req.idempotencyKey,
        },
        async () => {
          const academy = await academyOf(a.tenantID);
          if (channel !== "whatsapp")
            return testOne(
              a.tenantID,
              a.userID,
              channel as "email" | "push" | "in_app" | "sms",
              { subject: TITLE, title: TITLE, body: BODY, locale: "en", fromName: null },
              academy,
            );
          const phone = await phoneOf(a.tenantID, a.userID);
          if (!phone)
            return { channel, status: "skipped", note: "No mobile number on your profile" };
          const { outcome } = await withTenant(await getOrm(), a, async (em) => {
            const r = await sendWhatsApp(em, {
              to: phone,
              text: BODY,
              academyName: academy.name,
              locale: academy.defaultLocale,
              callbackData: null,
            });
            // No delivery row carries this number: the link lets the caller's erasure find the
            // WhatsApp window it opens (ACA-2211).
            await linkContact(em, "whatsapp", r.toHash, a.userID);
            return r;
          });
          return outcome.status === "sent"
            ? { channel, status: "sent", note: null }
            : {
                channel,
                status: outcome.status === "skipped" ? "skipped" : "failed",
                note: outcome.error,
              };
        },
      );
    }),
);
