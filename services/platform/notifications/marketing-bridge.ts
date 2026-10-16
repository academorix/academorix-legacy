import {
  isMarketingChannel,
  type MarketingChannel,
  type NotificationIntent,
} from "@academorix/domain";
import { renderEmail, type EmailLocale } from "@academorix/emails";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { people } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { sendEmail, sendPush } from "./channels";
import {
  academyOf,
  APP_URL,
  deliverIntent,
  emailRecipient,
  rememberTenant,
  sendSmsText,
} from "./core";
import { PushDeviceRow } from "./entities";
import { getOrm } from "./orm";
import { loadSmsConfig } from "./sms-config";
import { callbackDataFor, sendWhatsApp, whatsappAvailable } from "./whatsapp-send";

/*
 * Internal endpoints marketing calls in its own flow (spec 048). The tenant is always the
 * caller's (AuthData); marketing → notifications only (notifications never calls marketing).
 *
 *   syncMarketingConsent   keeps the second consent layer's read model (marketing_consents)
 *   deliverMarketing       hands recipient × channel intents (category `marketing`, one
 *                          dedupeKey per pair) to the pipeline and answers each decision
 *   sendMarketingTest      a test send to the CALLER only — their own address, devices and
 *                          number, taken from their session, never from the request (2.4)
 */

interface ConsentSyncWire {
  userId: string;
  channel: string;
  value: string;
  at: string;
}

export const syncMarketingConsent = api(
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/marketing-consent" },
  async (req: { records: ConsentSyncWire[] }): Promise<{ applied: number }> =>
    guard(async () => {
      const a = tenantCaller();
      let applied = 0;
      await withTenant(await getOrm(), a, async (em) => {
        await rememberTenant(em, a.tenantID);
        for (const r of req.records.slice(0, 1000)) {
          if (!isMarketingChannel(r.channel)) continue;
          const value =
            r.value === "opt_in" ? "opt_in" : r.value === "opt_out" ? "opt_out" : "none";
          const res = await em.execute<{ n: number }[]>(
            `INSERT INTO marketing_consents (tenant_id, user_id, channel, value, at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?)
             ON CONFLICT (tenant_id, user_id, channel) DO UPDATE
               SET value = EXCLUDED.value, at = EXCLUDED.at
               WHERE marketing_consents.at <= EXCLUDED.at
             RETURNING 1 AS n`,
            [fromPublicId("user", r.userId), r.channel, value, new Date(r.at).toISOString()],
          );
          applied += res.length;
        }
      });
      return { applied };
    }),
);

interface MarketingIntentWire {
  dedupeKey: string;
  recipientUserId: string;
  channel: string;
  title: string;
  body: string;
  sendAt: string | null;
  data: Record<string, string | number | boolean | null>;
}

export interface MarketingDecisionWire {
  dedupeKey: string;
  notificationId: string | null;
  duplicate: boolean;
  /** send | defer | skip */
  action: string;
  reason: string;
}

export const deliverMarketing = api(
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/marketing-intents" },
  async (req: { intents: MarketingIntentWire[] }): Promise<{ results: MarketingDecisionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const results: MarketingDecisionWire[] = [];
      for (const i of req.intents.slice(0, 500)) {
        if (!isMarketingChannel(i.channel)) throw APIError.invalidArgument("unknown channel");
        const intent = {
          category: "marketing",
          kind: "promotion",
          dedupeKey: i.dedupeKey,
          recipientUserId: i.recipientUserId,
          title: i.title,
          body: i.body,
          createdAt: new Date().toISOString(),
          channels: [i.channel],
          data: i.data,
        } as unknown as NotificationIntent;
        const r = await deliverIntent(
          a.tenantID,
          intent,
          i.sendAt ? new Date(i.sendAt) : new Date(),
        );
        const d = r.decisions.find((x) => x.channel === i.channel);
        results.push({
          dedupeKey: i.dedupeKey,
          notificationId: r.notificationId,
          duplicate: r.duplicate,
          action: d?.action ?? "skip",
          reason: d?.reason ?? "not_requested",
        });
      }
      return { results };
    }),
);

interface TestSendWire {
  channels: string[];
  locale: string;
  subject: string;
  title: string;
  /** Per channel body (SMS already carries its opt-out line). */
  bodies: Record<string, string>;
  fromName: string | null;
}

export interface TestSendResultWire {
  channel: string;
  status: "sent" | "skipped" | "failed";
  note: string | null;
}

export const sendMarketingTest = api(
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/marketing-test" },
  async (req: TestSendWire): Promise<{ results: TestSendResultWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const me = a.userID; // the caller — never a request field
      const academy = await academyOf(a.tenantID);
      const locale: EmailLocale = req.locale === "ar" ? "ar" : req.locale === "ru" ? "ru" : "en";
      const results: TestSendResultWire[] = [];
      for (const ch of req.channels) {
        if (!isMarketingChannel(ch)) continue;
        const body = req.bodies[ch] ?? "";
        results.push(await testOne(a.tenantID, me, ch, { ...req, body, locale }, academy));
      }
      return { results };
    }),
);

async function testOne(
  tenantId: string,
  userId: string,
  channel: MarketingChannel,
  m: { subject: string; title: string; body: string; locale: EmailLocale; fromName: string | null },
  academy: Awaited<ReturnType<typeof academyOf>>,
): Promise<TestSendResultWire> {
  const subject = `[Test] ${m.subject || m.title}`;
  if (channel === "email") {
    const c = await emailRecipient(tenantId, userId, academy);
    if (!c) return { channel, status: "skipped", note: "No email address on your account here" };
    const mail = await renderEmail("marketing-campaign", {
      academy: { name: academy.name, logoUrl: academy.logoUrl },
      locale: m.locale,
      subject,
      body: m.body,
      cta: null,
      unsubscribeUrl: `${APP_URL}/notifications/preferences`,
      preferencesUrl: `${APP_URL}/notifications/preferences`,
    });
    const out = await sendEmail({
      to: c.email,
      ...mail,
      idempotencyKey: `mkt-test:${newPublicId("event")}`,
      fromName: m.fromName ?? academy.name,
    });
    return out.status === "sent"
      ? { channel, status: "sent", note: null }
      : {
          channel,
          status: out.status === "skipped" ? "skipped" : "failed",
          note: "Email not sent",
        };
  }
  if (channel === "push") {
    const tokens = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.find(PushDeviceRow, { userId: userId as never, revokedAt: null }),
    );
    const out = await sendPush({
      tokens: tokens.map((t) => t.token),
      title: `[Test] ${m.title}`,
      body: m.body,
      data: { deepLink: "/notifications/preferences" },
    });
    return out.status === "sent"
      ? { channel, status: "sent", note: null }
      : { channel, status: "skipped", note: "No device with notifications on" };
  }
  if (channel === "in_app") {
    // The caller's own inbox only, category `marketing` (1.3). Written directly: the consent
    // layer guards sends to recipients, and this row can only ever reach the caller.
    const id = newPublicId("notification");
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute(
        `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, athlete_id, data,
                                    deep_link, actions, mandatory, in_inbox, dedupe_key, created_at)
         VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'marketing', 'promotion', ?, ?, NULL,
                 ?::jsonb, NULL, '[]'::jsonb, false, true, ?, now())`,
        [
          fromPublicId("notification", id),
          fromPublicId("user", userId),
          `[Test] ${m.title}`,
          m.body,
          JSON.stringify({ campaignId: "test" }),
          `mkt-test:${id}`,
        ],
      ),
    );
    return { channel, status: "sent", note: null };
  }
  // sms / whatsapp: the caller's own number, from people, never from the request.
  const phone = (
    await people.contactPhones(
      { userIds: [userId] },
      { authData: authAs({ tenantID: tenantId, name: "Notifications" }) },
    )
  ).phones[0]?.phone;
  if (channel === "whatsapp")
    return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      if (!whatsappAvailable())
        return { channel, status: "skipped" as const, note: "WhatsApp isn't set up yet" };
      if (!phone)
        return { channel, status: "skipped" as const, note: "No mobile number on your profile" };
      const r = await sendWhatsApp(em, {
        to: phone,
        text: `[Test] ${m.body}`,
        academyName: academy.name,
        locale: m.locale,
        callbackData: callbackDataFor(tenantId, null),
        purpose: "marketing",
      });
      return r.outcome.status === "sent"
        ? { channel, status: "sent" as const, note: null }
        : r.outcome.status === "skipped"
          ? { channel, status: "skipped" as const, note: "WhatsApp isn't available for this number" }
          : { channel, status: "failed" as const, note: r.outcome.error.slice(0, 60) };
    });
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const cfg = await loadSmsConfig(em);
    if (!cfg || cfg.status !== "verified")
      return { channel, status: "skipped" as const, note: "SMS isn't set up yet" };
    if (!phone)
      return { channel, status: "skipped" as const, note: "No mobile number on your profile" };
    const r = await sendSmsText(em, tenantId, {
      to: phone,
      body: `[Test] ${m.body}`,
      idempotencyKey: `mkt-test:${newPublicId("event")}`,
    });
    const out = r.outcome;
    if (out.status === "sent") return { channel, status: "sent" as const, note: null };
    return out.status === "skipped"
      ? { channel, status: "skipped" as const, note: "SMS isn't set up yet" }
      : { channel, status: "failed" as const, note: out.error.slice(0, 60) };
  });
}

/** `GET` — whether WhatsApp can send in this environment (marketing's channel list). */
export const whatsappStatus = api(
  { expose: false, auth: true, method: "GET", path: "/internal/notifications/whatsapp-status" },
  async (): Promise<{ available: boolean }> =>
    guard(async () => {
      tenantCaller();
      return { available: whatsappAvailable() };
    }),
);
