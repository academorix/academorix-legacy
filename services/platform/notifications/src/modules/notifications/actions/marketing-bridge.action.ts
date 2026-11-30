import {
  isMarketingChannel,
  type MarketingChannel,
  type NotificationIntent,
} from "@academorix/domain";
import { emailLocale, renderEmail, type EmailLocale } from "@academorix/emails";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { api } from "encore.dev/api";
import { people } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { sendEmail, sendPush } from "../services/channels.service";
import {
  academyOf,
  APP_URL,
  emailAcademy,
  emailRecipient,
  marketingConsentOf,
  rememberTenant,
  smsCallbackUrl,
} from "../services/core.service";
import { linkContact } from "../services/contact-members.service";
import { deliverIntents } from "../services/fanout.service";
import { PushDeviceRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { smsProvider } from "../../providers/functions/registry.function";
import { ProviderError } from "../../providers/services/sms.service";
import { credentialsFor, loadSmsConfig } from "../services/sms-config.service";
import { textSuppressed } from "../services/text-suppressions.service";

/*
 * Internal endpoints marketing calls in its own flow (spec 048). The tenant is always the
 * caller's (AuthData); marketing → notifications only (notifications never calls marketing).
 *
 *   syncMarketingConsent   keeps the second consent layer's read model (marketing_consents)
 *   deliverMarketing       hands recipient × channel intents (category `marketing`, one
 *                          dedupeKey per pair) to the pipeline and answers each decision
 *   myMarketingConsentLayer  the CALLER's own channels opted in on this layer (in-app reads, R1-100)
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
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/marketing-consent",
    tags: ["writes-as-caller"],
  },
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

/**
 * The caller's own opted-in channels on the second consent layer (marketing's in-app read checks
 * both layers before it shows a banner or pop-up, R1-100). The user is the session's, never input.
 */
export const myMarketingConsentLayer = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/notifications/marketing-consent/mine",
  },
  async (): Promise<{ optedIn: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const layer = await withTenant(await getOrm(), a, (em) => marketingConsentOf(em, a.userID));
      return {
        optedIn: Object.entries(layer)
          .filter(([, on]) => on === true)
          .map(([channel]) => channel),
      };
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
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/marketing-intents",
    tags: ["writes-as-caller"],
  },
  async (req: { intents: MarketingIntentWire[] }): Promise<{ results: MarketingDecisionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const batch = req.intents.slice(0, 500);
      for (const i of batch)
        if (!isMarketingChannel(i.channel))
          throw coded.invalidArgument("notifications_unknown_channel", "unknown channel");
      const createdAt = new Date().toISOString();
      const intentOf = (i: MarketingIntentWire) =>
        ({
          category: "marketing",
          kind: "promotion",
          dedupeKey: i.dedupeKey,
          recipientUserId: i.recipientUserId,
          title: i.title,
          body: i.body,
          createdAt,
          channels: [i.channel],
          data: i.data,
        }) as unknown as NotificationIntent;
      // ACA-2242: one batch per send time (a campaign usually has one), not one call per person;
      // the sends go to the bulk dispatch lane.
      const bySendAt = new Map<string, number[]>();
      for (const [k, i] of batch.entries()) {
        const key = i.sendAt ?? "";
        bySendAt.set(key, [...(bySendAt.get(key) ?? []), k]);
      }
      const results = Array.from<MarketingDecisionWire>({ length: batch.length });
      for (const [sendAt, idx] of bySendAt) {
        const out = await deliverIntents(
          a.tenantID,
          idx.map((k) => intentOf(batch[k]!)),
          sendAt ? new Date(sendAt) : new Date(),
          { lanes: true },
        );
        for (const [j, k] of idx.entries()) {
          const i = batch[k]!;
          const r = out[j]!;
          const d = r.decisions.find((x) => x.channel === i.channel);
          results[k] = {
            dedupeKey: i.dedupeKey,
            notificationId: r.notificationId,
            duplicate: r.duplicate,
            action: d?.action ?? "skip",
            reason: d?.reason ?? "not_requested",
          };
        }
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
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/marketing-test",
    tags: ["writes-as-caller"],
  },
  async (req: TestSendWire): Promise<{ results: TestSendResultWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const me = a.userID; // the caller — never a request field
      const academy = await academyOf(a.tenantID);
      const locale: EmailLocale = emailLocale(req.locale);
      const results: TestSendResultWire[] = [];
      for (const ch of req.channels) {
        if (!isMarketingChannel(ch)) continue;
        const body = req.bodies[ch] ?? "";
        results.push(await testOne(a.tenantID, me, ch, { ...req, body, locale }, academy));
      }
      return { results };
    }),
);

export async function testOne(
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
      academy: emailAcademy(academy),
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
      sender: "academy",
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
      inbox: { tenantId, userId },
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
  // sms
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const cfg = await loadSmsConfig(em);
    if (!cfg || cfg.status !== "verified")
      return { channel, status: "skipped" as const, note: "SMS isn't set up yet" };
    const creds = await credentialsFor(em, tenantId, cfg);
    if (!creds) return { channel, status: "skipped" as const, note: "SMS isn't set up yet" };
    const phone = (
      await people.contactPhones(
        { userIds: [userId] },
        { authData: authAs({ tenantID: tenantId, name: "Notifications" }) },
      )
    ).phones[0]?.phone;
    if (!phone)
      return { channel, status: "skipped" as const, note: "No mobile number on your profile" };
    // No delivery row carries this number: the link lets the caller's erasure find a START /
    // STOP row a reply to the test leaves (ACA-2211).
    await linkContact(em, "sms", sha256Hex(phone), userId);
    // Never to a number on the suppression list, a test included (ACA-2203).
    if (await textSuppressed(em, "sms", phone))
      return { channel, status: "skipped" as const, note: "This number replied STOP by SMS" };
    try {
      await smsProvider(cfg.provider).send(
        {
          to: phone,
          from: cfg.sender,
          body: `[Test] ${m.body}`,
          idempotencyKey: `mkt-test:${newPublicId("event")}`,
          statusCallbackUrl: smsCallbackUrl(cfg.provider, tenantId),
        },
        creds,
      );
      return { channel, status: "sent" as const, note: null };
    } catch (e) {
      return {
        channel,
        status: "failed" as const,
        note: e instanceof ProviderError ? e.providerCode : "SMS not sent",
      };
    }
  });
}
