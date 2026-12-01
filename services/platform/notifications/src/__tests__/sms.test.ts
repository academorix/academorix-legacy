import { keyringFrom } from "@academorix/backend-kit/token-crypto";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { marketing, notifications, people, settings } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academorix/academy/people/src/__tests__/testing";
import { dispatchDue, sendDigests } from "../modules/notifications/services/core.service";
import { DeliveryRow, NotificationRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import {
  setProviderFetchForTests,
  type WebhookRequest,
} from "../modules/providers/services/sms.service";
import { twilio, twilioSignature } from "../modules/providers/functions/twilio.function";
import { whatsappSignature } from "../modules/providers/functions/whatsapp.function";
import { handleWhatsAppWebhook } from "../modules/whatsapp/actions/whatsapp.action";
import { setWhatsAppForTests } from "../modules/whatsapp/services/whatsapp-send.service";
import { unifonic, unifonicSignature } from "../modules/providers/functions/unifonic.function";
import { handleSmsWebhook, stopSender } from "../modules/notifications/actions/webhooks.action";
import { smsCredentialsKey } from "../modules/notifications/functions/settings-definitions.function";
import { readSecret } from "../modules/notifications/services/sms-config.service";
import { onAccountErased } from "../modules/notifications/listeners/member-erasure.listener";
import { textSuppressed } from "../modules/notifications/services/text-suppressions.service";

/*
 * The SMS port (spec 048): adapters, the academy's provider config with write-only encrypted
 * credentials (Property 7), verification, delivery through the port with the second consent
 * layer (Property 1), signed webhooks (Property 9: 401 unless signed), inbound STOP → opt-out
 * (Property 3), and an authentication failure pausing the channel (7.7). Every provider call
 * goes to a fake fetch — no network, no secrets.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 50): Promise<T> => {
  let v = await fn();
  for (let i = 0; i < tries && !ok(v); i++) {
    await new Promise((r) => setTimeout(r, 100));
    v = await fn();
  }
  return v;
};

interface Call {
  url: string;
  method: string;
  body: string;
  authorization: string;
}
let calls: Call[] = [];
let answer: (c: Call) => Response = () => new Response("{}", { status: 200 });
function fake() {
  calls = [];
  setProviderFetchForTests(async (url, init) => {
    const c = {
      url,
      method: String(init.method ?? "GET"),
      body: String(init.body ?? ""),
      authorization: String((init.headers as Record<string, string> | undefined)?.authorization),
    };
    calls.push(c);
    return answer(c);
  });
}
afterEach(() => setProviderFetchForTests(null));

// Unique across tests (fake() resets `calls`): a message SID never repeats in the suite.
let sid = 0;
const twilioOk = (c: Call) =>
  c.method === "GET"
    ? new Response(JSON.stringify({ sid: "AC123" }), { status: 200 })
    : new Response(JSON.stringify({ sid: `SM${++sid}abc`, num_segments: "2" }), {
        status: 201,
      });

const TOKEN = "tok-test-value-9f8e7d";
const SENDER = `MG${"a".repeat(32)}`;
const WEBHOOK_URL = "https://api.example.test/notifications/webhooks/sms/twilio/x";
/** 12:00 in Dubai — outside the recipients' quiet hours whenever the suite runs. */
const NOON = (() => {
  const d = new Date();
  d.setUTCHours(8, 0, 0, 0);
  return d.toISOString();
})();

let W: TestWorld;
let guardian: string;
let guardian2: string;

beforeAll(async () => {
  W = await buildTestWorld("sms");
  guardian = (await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk }))
    .guardians[0]!.userId;
  guardian2 = (
    await people.createAthlete(draft(W.teams.u10b.id) as never, { authData: W.frontDesk })
  ).guardians[0]!.userId;
  // Spec 052: staff-typed guardians claim their invite, so their links are active.
  await W.claim(guardian);
  await W.claim(guardian2);
});

describe("adapters", () => {
  it("twilio: signature over URL + sorted params; status and inbound parsing", () => {
    const body = new URLSearchParams({
      MessageSid: "SM1",
      MessageStatus: "delivered",
      To: "+97150",
    }).toString();
    const sig = twilioSignature(TOKEN, WEBHOOK_URL, new URLSearchParams(body));
    const req: WebhookRequest = {
      url: WEBHOOK_URL,
      headers: { "x-twilio-signature": sig },
      rawBody: body,
    };
    expect(twilio.verifyWebhook(req, { accountSid: "AC1", authToken: TOKEN })).toBe(true);
    expect(twilio.verifyWebhook(req, { accountSid: "AC1", authToken: "other" })).toBe(false);
    expect(
      twilio.verifyWebhook({ ...req, headers: {} }, { accountSid: "AC1", authToken: TOKEN }),
    ).toBe(false);
    expect(twilio.parseWebhook(req)).toEqual({
      kind: "status",
      providerMessageId: "SM1",
      status: "delivered",
      units: null,
    });
    const inbound = new URLSearchParams({
      MessageSid: "SM2",
      SmsStatus: "received",
      From: "+971501112222",
      Body: "STOP",
    }).toString();
    expect(twilio.parseWebhook({ ...req, rawBody: inbound })).toEqual({
      kind: "inbound",
      from: "+971501112222",
      text: "STOP",
    });
    expect(twilio.validateSender(SENDER)).toBe(true);
    expect(twilio.validateSender("not a valid sender id")).toBe(false);
    expect(twilio.repliesToKeyword("stop")).toBe(true);
    expect(twilio.repliesToKeyword("إيقاف")).toBe(false);
  });

  it("unifonic: bearer or HMAC; JSON or form bodies", () => {
    const raw = JSON.stringify({ messageId: "77", status: "Delivered" });
    const creds = { appSid: "app", webhookSecret: "whsec" };
    expect(
      unifonic.verifyWebhook(
        { url: "", headers: { authorization: "Bearer whsec" }, rawBody: raw },
        creds,
      ),
    ).toBe(true);
    expect(
      unifonic.verifyWebhook(
        {
          url: "",
          headers: { "x-unifonic-signature": unifonicSignature("whsec", raw) },
          rawBody: raw,
        },
        creds,
      ),
    ).toBe(true);
    expect(unifonic.verifyWebhook({ url: "", headers: {}, rawBody: raw }, creds)).toBe(false);
    expect(unifonic.parseWebhook({ url: "", headers: {}, rawBody: raw })).toMatchObject({
      kind: "status",
      status: "delivered",
    });
    expect(
      unifonic.parseWebhook({
        url: "",
        headers: {},
        rawBody: "from=971501112222&body=%D8%A5%D9%8A%D9%82%D8%A7%D9%81",
      }),
    ).toEqual({
      kind: "inbound",
      from: "+971501112222",
      text: "إيقاف",
    });
  });

  it("twilio: calls authenticate with the restricted API key, else the auth token (13.10)", async () => {
    fake();
    answer = twilioOk;
    const input = {
      to: "+971501112222",
      from: SENDER,
      body: "x",
      idempotencyKey: "k",
      statusCallbackUrl: null,
    };
    const basic = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;
    const keyed = { accountSid: "AC1", apiKeySid: "SK1", apiKeySecret: "ks", authToken: TOKEN };
    await twilio.verifyCredentials(keyed);
    await twilio.send(input, keyed);
    // Messages: Read proves a restricted key; the Account resource would 401 for one.
    expect(calls[0]!.url).toContain("/Accounts/AC1/Messages.json");
    expect(calls.map((c) => c.authorization)).toEqual([basic("SK1", "ks"), basic("SK1", "ks")]);
    await twilio.send(input, { accountSid: "AC1", authToken: TOKEN });
    expect(calls[2]!.authorization).toBe(basic("AC1", TOKEN));
    expect(
      await twilio
        .send(input, { accountSid: "AC1", apiKeySid: "SK1" })
        .catch((e: { code: string }) => e.code),
    ).toBe("AUTH");
  });

  it("maps a provider authentication failure to AUTH", async () => {
    fake();
    answer = () => new Response(JSON.stringify({ code: 20003 }), { status: 401 });
    expect(
      await twilio
        .send(
          {
            to: "+971501112222",
            from: SENDER,
            body: "x",
            idempotencyKey: "k",
            statusCallbackUrl: null,
          },
          { accountSid: "AC1", authToken: "bad" },
        )
        .catch((e: { code: string }) => e.code),
    ).toBe("AUTH");
  });
});

describe("provider config and credentials (Property 7; 7.1–7.4)", () => {
  it("only the academy admin changes it", async () => {
    expect(
      await code(
        notifications.updateSmsProviderConfig(
          {
            idempotencyKey: idem(),
            version: 0,
            provider: "twilio",
            accountModel: "byo",
            sender: SENDER,
          },
          { authData: W.coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("stores BYO credentials encrypted and never returns them", async () => {
    const v0 = await notifications.smsProviderConfig({ authData: W.owner });
    expect(v0.status).toBe("unconfigured");
    const v1 = await notifications.updateSmsProviderConfig(
      {
        idempotencyKey: idem(),
        version: v0.version,
        provider: "twilio",
        accountModel: "byo",
        sender: SENDER,
      },
      { authData: W.owner },
    );
    expect(v1.status).toBe("unverified");
    const v2 = await notifications.setSmsProviderCredentials(
      {
        idempotencyKey: idem(),
        provider: "twilio",
        values: {
          accountSid: "AC123",
          apiKeySid: "SK123",
          apiKeySecret: "key-secret-test",
          authToken: TOKEN,
        },
      },
      { authData: W.owner },
    );
    expect(v2.credentials.set).toBe(true);
    expect(v2.credentials.setAt).toBeTruthy();
    expect(JSON.stringify(v2)).not.toContain(TOKEN);
    expect(JSON.stringify(v2)).not.toContain("AC123");
    // Stored as the settings `secret` key (sealed there, spec 049), not in the former table.
    const legacy = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ ciphertext: string }[]>(`SELECT ciphertext FROM provider_credentials`),
    );
    expect(legacy).toHaveLength(0);
    const status = await settings.moduleSecretStatus({
      caller: "notifications",
      tenantId: W.tenantId,
      key: smsCredentialsKey("twilio"),
    });
    expect(status.set).toBe(true);
    expect(JSON.stringify(status)).not.toContain(TOKEN);
  });

  it("refuses another module's read of the credentials", async () => {
    expect(
      await code(
        settings.moduleSecret({
          caller: "marketing",
          tenantId: W.tenantId,
          key: smsCredentialsKey("twilio"),
        }),
      ),
    ).toBe("permission_denied");
  });

  it("moves a former provider_credentials row into settings once, never over a newer value", async () => {
    // Sealed the way pre-049 rows were: the development ProviderCredentialKey under `encore test`.
    const ring = keyringFrom({
      value: undefined,
      allowDevKey: true,
      name: "ProviderCredentialKey",
    });
    const legacyRow = (em: EntityManager, appSid: string) => {
      const sealed = ring.seal(JSON.stringify({ appSid }), `${W.tenantId}:sms:unifonic`);
      return em.execute(
        `INSERT INTO provider_credentials (tenant_id, provider, key_id, ciphertext, set_at, set_by)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'unifonic', ?, ?, now(), NULL)`,
        [sealed.keyId, sealed.blob],
      );
    };
    const orm = await getOrm();
    const t = { tenantID: W.tenantId };
    await withTenant(orm, t, (em) => legacyRow(em, "legacy-sid-1"));
    expect(await withTenant(orm, t, (em) => readSecret(em, W.tenantId, "unifonic"))).toEqual({
      appSid: "legacy-sid-1",
    });
    const left = await withTenant(orm, t, (em) =>
      em.execute(`SELECT 1 FROM provider_credentials WHERE provider = 'unifonic'`),
    );
    expect(left).toHaveLength(0);
    // A stale row reappearing (a racing writer) never replaces the value already moved.
    await withTenant(orm, t, (em) => legacyRow(em, "legacy-sid-2"));
    expect(await withTenant(orm, t, (em) => readSecret(em, W.tenantId, "unifonic"))).toEqual({
      appSid: "legacy-sid-1",
    });
  });

  it("verifies with a provider call and a test SMS to the admin's own number", async () => {
    fake();
    answer = twilioOk;
    const r = await notifications.verifySmsProviderConfig(
      { idempotencyKey: idem(), testNumber: "+971 55 000 1111" },
      { authData: W.owner },
    );
    expect(r.status).toBe("verified");
    expect(calls[0]!.method).toBe("GET");
    expect(new URLSearchParams(calls[1]!.body).get("To")).toBe("+971550001111");
    expect(new URLSearchParams(calls[1]!.body).get("MessagingServiceSid")).toBe(SENDER);
    expect((await notifications.smsProviderConfig({ authData: W.owner })).status).toBe("verified");
  });
});

describe("delivery through the port (Property 1, 9; 6.4, 7.7, 7.8)", () => {
  let providerRef = "";

  it("sends to the recipient's number only with an opt-in; records provider facts", async () => {
    fake();
    answer = twilioOk;
    await notifications.syncMarketingConsent(
      {
        records: [
          { userId: guardian, channel: "sms", value: "opt_in", at: new Date().toISOString() },
        ],
      },
      { authData: W.owner },
    );
    const out = await notifications.deliverMarketing(
      {
        intents: [
          {
            dedupeKey: `t:${idem()}`,
            recipientUserId: guardian,
            channel: "sms",
            title: "Open day",
            body: "Open day Saturday\nReply STOP to opt out",
            sendAt: NOON,
            data: { campaignId: "mca_x", sendId: "msd_x" },
          },
          {
            dedupeKey: `t:${idem()}`,
            recipientUserId: guardian2,
            channel: "sms",
            title: "Open day",
            body: "Open day",
            sendAt: NOON,
            data: { campaignId: "mca_x" },
          },
        ],
      },
      { authData: W.owner },
    );
    expect(out.results[0]).toMatchObject({ action: "send" });
    // guardian2 never opted in: the second layer skips them whatever marketing asked.
    expect(out.results[1]).toMatchObject({ action: "skip", reason: "no_consent" });
    const sms = calls.filter((c) => c.method === "POST");
    expect(sms).toHaveLength(1);
    expect(new URLSearchParams(sms[0]!.body).get("To")).toBe("+971501112222");
    expect(new URLSearchParams(sms[0]!.body).get("Body")).toContain("Reply STOP");
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<
        { provider: string; units: number; to_hash: string; provider_ref: string; status: string }[]
      >(
        `SELECT provider, units, to_hash, provider_ref, status FROM deliveries WHERE channel = 'sms'`,
      ),
    );
    expect(row[0]).toMatchObject({ provider: "twilio", units: 2, status: "sent" });
    expect(row[0]!.to_hash).toHaveLength(64);
    providerRef = row[0]!.provider_ref;
  });

  it("reports SMS available in the preference views once the provider is verified (S.72)", async () => {
    const v = await notifications.notificationPreferences({ authData: W.owner });
    expect(v.channels.find((c) => c.channel === "sms")?.available).toBe(true);
    const admin = await notifications.adminNotificationSettings({ authData: W.owner });
    expect(admin.channels.find((c) => c.channel === "sms")?.available).toBe(true);
  });

  /** A transactional WhatsApp (or SMS) delivery for `guardian`, queued for dispatch. */
  async function seedWhatsApp(channel: "whatsapp" | "sms" = "whatsapp") {
    const nid = newPublicId("notification");
    const did = newPublicId("delivery");
    const at = new Date();
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      em.create(NotificationRow, {
        id: nid as never,
        tenantId: W.tenantId as never,
        recipientUserId: guardian as never,
        // A real kind that may go by text (FOLLOWUP-G `TEXT_POLICY`): schedule.session_changed.
        category: "schedule",
        kind: "session_changed",
        title: "Session moved",
        body: "Training moved to 6pm",
        athleteId: null,
        data: {},
        deepLink: null,
        actions: [],
        mandatory: false,
        inInbox: true,
        dedupeKey: `fb:${nid}`,
        createdAt: at,
      });
      await em.flush();
      em.create(DeliveryRow, {
        id: did as never,
        tenantId: W.tenantId as never,
        notificationId: nid as never,
        recipientUserId: guardian as never,
        channel,
        mode: "instant",
        status: "queued",
        attempts: [],
        providerRef: null,
        sendAt: at,
        nextRetryAt: null,
        lastError: null,
        createdAt: at,
        updatedAt: at,
      });
      await em.flush();
    });
    return did;
  }
  const rowOf = async (id: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOneOrFail(DeliveryRow, { id: id as never }),
    );
  const WA = {
    accessToken: "wa-test-token",
    appSecret: "wa-test-app-secret",
    phoneNumberId: "1055",
  };
  const metaFails = (c: Call) =>
    c.url.includes("graph.facebook.com")
      ? new Response(JSON.stringify({ error: { code: 131026 } }), { status: 400 })
      : twilioOk(c);

  it("falls back from WhatsApp to SMS: the row ends on sms with the SMS ref, one sent attempt (13.2)", async () => {
    setWhatsAppForTests(WA);
    fake();
    answer = metaFails;
    const id = await seedWhatsApp();
    await dispatchDue(W.tenantId, { deliveryId: id });
    const dl = await rowOf(id);
    expect(dl).toMatchObject({ channel: "sms", status: "sent", provider: "twilio", units: 2 });
    expect(dl.providerRef).toMatch(/^SM\d+abc$/);
    expect(dl.toHash).toHaveLength(64);
    expect(dl.attempts.filter((a) => a.status === "sent")).toHaveLength(1);
    expect(dl.attempts.filter((a) => a.status === "bounced")).toHaveLength(1);
    expect(calls.filter((c) => c.url.includes("graph.facebook.com"))).toHaveLength(1);
    // The SMS status callback now finds the row by (providerRef, channel = sms).
    const body = new URLSearchParams({ MessageSid: dl.providerRef!, MessageStatus: "delivered" });
    const r = await handleSmsWebhook("twilio", W.tenantId, {
      url: WEBHOOK_URL,
      headers: { "x-twilio-signature": twilioSignature(TOKEN, WEBHOOK_URL, body) },
      rawBody: body.toString(),
    });
    expect(r.status).toBe(200);
    expect((await rowOf(id)).status).toBe("delivered");
  });

  it("an asynchronous 'not on WhatsApp' status falls back to SMS too (13.2)", async () => {
    setWhatsAppForTests(WA);
    fake();
    answer = (c) =>
      c.url.includes("graph.facebook.com")
        ? new Response(JSON.stringify({ messages: [{ id: "wamid.async1" }] }), { status: 200 })
        : twilioOk(c);
    const id = await seedWhatsApp();
    await dispatchDue(W.tenantId, { deliveryId: id });
    expect(await rowOf(id)).toMatchObject({ channel: "whatsapp", status: "sent" });
    const rawBody = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: "wamid.async1",
                    status: "failed",
                    errors: [{ code: 131026 }],
                    biz_opaque_callback_data: `${W.tenantId}:${id}`,
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const hook = await handleWhatsAppWebhook({
      headers: { "x-hub-signature-256": `sha256=${whatsappSignature(WA.appSecret, rawBody)}` },
      rawBody,
    });
    expect(hook.status).toBe(200);
    const dl = await rowOf(id);
    expect(dl).toMatchObject({ channel: "sms", status: "sent", provider: "twilio" });
    expect(dl.providerRef).toMatch(/^SM\d+abc$/);
    expect(dl.attempts.some((a) => a.error?.startsWith("whatsapp: whatsapp:131026"))).toBe(true);
  });

  it("sends a due SMS digest through the provider, one text for the batch (S.70)", async () => {
    fake();
    answer = twilioOk;
    const past = new Date(Date.now() - 60_000);
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      for (const title of ["Training moved to 6pm", "Match kit reminder"]) {
        const nid = newPublicId("notification");
        em.create(NotificationRow, {
          id: nid as never,
          tenantId: W.tenantId as never,
          recipientUserId: guardian as never,
          category: "schedule",
          kind: "session_changed",
          title,
          body: title,
          athleteId: null,
          data: {},
          deepLink: null,
          actions: [],
          mandatory: false,
          inInbox: true,
          dedupeKey: `digest-test:${nid}`,
          createdAt: past,
        });
        await em.flush();
        em.create(DeliveryRow, {
          id: newPublicId("delivery") as never,
          tenantId: W.tenantId as never,
          notificationId: nid as never,
          recipientUserId: guardian as never,
          channel: "sms",
          mode: "digest",
          status: "queued",
          attempts: [],
          providerRef: null,
          sendAt: past,
          nextRetryAt: null,
          lastError: null,
          createdAt: past,
          updatedAt: past,
        });
      }
      await em.flush();
    });
    expect(await sendDigests(W.tenantId)).toBeGreaterThanOrEqual(1);
    const sms = calls.filter((c) => c.method === "POST");
    expect(sms).toHaveLength(1);
    const body = new URLSearchParams(sms[0]!.body).get("Body")!;
    expect(body).toContain("2 updates");
    // FOLLOWUP-G: counts per section only, never a notice's title (it may name a child).
    expect(body).not.toContain("Training moved to 6pm");
    const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ status: string; provider: string }[]>(
        `SELECT status, provider FROM deliveries WHERE channel = 'sms' AND mode = 'digest'`,
      ),
    );
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ status: "sent", provider: "twilio" });
  });

  it("answers 401 to an unsigned or mis-signed webhook and changes nothing", async () => {
    const body = new URLSearchParams({
      MessageSid: providerRef,
      MessageStatus: "delivered",
    }).toString();
    expect(
      (
        await handleSmsWebhook("twilio", W.tenantId, {
          url: WEBHOOK_URL,
          headers: {},
          rawBody: body,
        })
      ).status,
    ).toBe(401);
    const bad = twilioSignature("wrong-token", WEBHOOK_URL, new URLSearchParams(body));
    expect(
      (
        await handleSmsWebhook("twilio", W.tenantId, {
          url: WEBHOOK_URL,
          headers: { "x-twilio-signature": bad },
          rawBody: body,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await handleSmsWebhook("unifonic", W.tenantId, {
          url: WEBHOOK_URL,
          headers: {},
          rawBody: body,
        })
      ).status,
    ).toBe(401);
    expect(
      (await handleSmsWebhook("nope", W.tenantId, { url: WEBHOOK_URL, headers: {}, rawBody: body }))
        .status,
    ).toBe(404);
  });

  it("a signed status callback marks the delivery delivered", async () => {
    const body = new URLSearchParams({
      MessageSid: providerRef,
      MessageStatus: "delivered",
    }).toString();
    const sig = twilioSignature(TOKEN, WEBHOOK_URL, new URLSearchParams(body));
    const r = await handleSmsWebhook("twilio", W.tenantId, {
      url: WEBHOOK_URL,
      headers: { "x-twilio-signature": sig },
      rawBody: body,
    });
    expect(r.status).toBe(200);
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ status: string }[]>(`SELECT status FROM deliveries WHERE provider_ref = ?`, [
        providerRef,
      ]),
    );
    expect(row[0]!.status).toBe("delivered");
  });

  it("an inbound Arabic STOP opts the guardian out and is confirmed once (TwiML)", async () => {
    const s = await marketing.marketingSettings({ authData: W.owner });
    await marketing.recordMarketingConsent(
      {
        idempotencyKey: idem(),
        userId: guardian,
        channels: ["sms"],
        value: "opt_in",
        source: "console_staff",
        textVersion: s.consentTextVersion,
      },
      { authData: W.owner },
    );
    const body = new URLSearchParams({
      MessageSid: "SMin1",
      SmsStatus: "received",
      From: "+971501112222",
      Body: "إيقاف",
    }).toString();
    const sig = twilioSignature(TOKEN, WEBHOOK_URL, new URLSearchParams(body));
    const r = await handleSmsWebhook("twilio", W.tenantId, {
      url: WEBHOOK_URL,
      headers: { "x-twilio-signature": sig },
      rawBody: body,
    });
    expect(r.status).toBe(200);
    expect(r.contentType).toBe("text/xml");
    expect(r.body).toContain("<Message>");
    const v = await until(
      () => marketing.personMarketingConsent({ userId: guardian }, { authData: W.owner }),
      (x) => x.channels.find((c) => c.channel === "sms")?.value === "opt_out",
    );
    expect(v.channels.find((c) => c.channel === "sms")?.value).toBe("opt_out");
    expect(v.history[0]).toMatchObject({ source: "keyword", value: "opt_out" });
  });

  it("STOP also stops transactional SMS from this academy to the number, until START (FOLLOWUP-G)", async () => {
    fake();
    answer = twilioOk;
    const stopped = await seedWhatsApp("sms");
    await dispatchDue(W.tenantId, { deliveryId: stopped });
    expect(await rowOf(stopped)).toMatchObject({
      status: "skipped",
      lastError: "recipient replied STOP by SMS",
    });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    const start = new URLSearchParams({
      MessageSid: "SMin2",
      SmsStatus: "received",
      From: "+971501112222",
      Body: "START",
    }).toString();
    const r = await handleSmsWebhook("twilio", W.tenantId, {
      url: WEBHOOK_URL,
      headers: {
        "x-twilio-signature": twilioSignature(TOKEN, WEBHOOK_URL, new URLSearchParams(start)),
      },
      rawBody: start,
    });
    expect(r.status).toBe(200);
    const again = await seedWhatsApp("sms");
    await dispatchDue(W.tenantId, { deliveryId: again });
    expect(await rowOf(again)).toMatchObject({ status: "sent", provider: "twilio" });
    // Kind-only words: the notice's own text never reaches the SMS (FOLLOWUP-G).
    const text = new URLSearchParams(calls.filter((c) => c.method === "POST")[0]!.body).get("Body");
    expect(text).not.toContain("Training moved to 6pm");
  });

  it("ACA-1681: erasing one of two guardians who share a number with a STOP keeps the STOP; the other isn't texted", async () => {
    fake();
    answer = twilioOk;
    const inbound = async (word: string, sidIn: string) => {
      const b = new URLSearchParams({
        MessageSid: sidIn,
        SmsStatus: "received",
        From: "+971501112222",
        Body: word,
      }).toString();
      const r = await handleSmsWebhook("twilio", W.tenantId, {
        url: WEBHOOK_URL,
        headers: {
          "x-twilio-signature": twilioSignature(TOKEN, WEBHOOK_URL, new URLSearchParams(b)),
        },
        rawBody: b,
      });
      expect(r.status).toBe(200);
    };
    await inbound("STOP", "SMin1681a");
    // The STOP-skipped delivery still records the number's hash (core.ts attemptSms).
    const skipped = await seedWhatsApp("sms");
    await dispatchDue(W.tenantId, { deliveryId: skipped });
    const sk = await rowOf(skipped);
    expect(sk).toMatchObject({ status: "skipped", lastError: "recipient replied STOP by SMS" });
    expect(sk.toHash).toHaveLength(64);
    const hash = sk.toHash!;
    const sql = async (q: string, p: unknown[] = []) =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) => em.execute(q, p));
    // Guardian A shares the number and was texted at it; guardian B's deliveries carry no hash and
    // B has no contact_members link to it (the shape before the hash moved ahead of the STOP check
    // and before ACA-2211's links), so the delivery log alone doesn't show the number as shared.
    const a = newPublicId("user");
    const t = fromPublicId("tenant", W.tenantId);
    const ntf = fromPublicId("notification", newPublicId("notification"));
    await sql(
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
      [ntf, t, fromPublicId("user", a), `aca-1681:${ntf}`],
    );
    await sql(
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'sms', 'instant', 'sent', '[]', now(), now(), now(), ?)`,
      [fromPublicId("delivery", newPublicId("delivery")), t, ntf, fromPublicId("user", a), hash],
    );
    await sql(`UPDATE deliveries SET to_hash = NULL WHERE recipient_user_id = ?::uuid`, [
      fromPublicId("user", guardian),
    ]);
    // attemptSms links B to the hash before the STOP check: 34d3c0a6b1 "fix(notifications): erasure
    // follow-ups: links, provider ids, queued race, STOP owner (ACA-2211)". The STOP-skipped delivery
    // above really linked B; this case then strips the link back to the legacy shape (no link).
    const linkedB = (await sql(
      `SELECT count(*)::int AS n FROM contact_members
        WHERE tenant_id = ?::uuid AND channel = 'sms' AND to_hash = ? AND user_id = ?::uuid`,
      [t, hash, fromPublicId("user", guardian)],
    )) as { n: number }[];
    expect(linkedB[0]!.n).toBe(1);
    await sql(`DELETE FROM contact_members WHERE tenant_id = ?::uuid AND user_id = ?::uuid`, [
      t,
      fromPublicId("user", guardian),
    ]);
    const links = (await sql(
      `SELECT count(*)::int AS n FROM contact_members WHERE to_hash = ? AND user_id <> ?::uuid`,
      [hash, fromPublicId("user", a)],
    )) as { n: number }[];
    expect(links[0]!.n).toBe(0);
    // Guardian A is erased.
    expect((await onAccountErased({ version: 1, userId: a })).hashes).toBe(1);
    const stop = (await sql(
      `SELECT count(*)::int AS n FROM sms_contacts WHERE to_hash = ? AND opted_out_at IS NOT NULL`,
      [hash],
    )) as { n: number }[];
    // ACA-2203: by the log the STOP row was the erased member's alone, so it went with their other
    // rows; the suppression list (an HMAC of the number, no member link) still holds the STOP.
    expect(stop[0]!.n).toBe(0);
    const listed = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        textSuppressed(em, "sms", "+971501112222"),
      );
    expect(await listed()).toBe(true);
    // Guardian B is not texted.
    const after = await seedWhatsApp("sms");
    await dispatchDue(W.tenantId, { deliveryId: after });
    expect(await rowOf(after)).toMatchObject({
      status: "skipped",
      lastError: "recipient replied STOP by SMS",
    });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await inbound("START", "SMin1681b");
    // Only a START from the number takes it off the list.
    expect(await listed()).toBe(false);
  });

  it("ACA-2211: a repeat STOP is attributed only to a member whose text was sent, never to one a STOP skipped", async () => {
    // Decision: a STOP-skipped delivery carries the hash (ACA-1681) but reached no one, so it never
    // gives its member a marketing opt-out; the number-wide stop holds for everyone regardless.
    const t = fromPublicId("tenant", W.tenantId);
    const hash = `aca-2211-${newPublicId("event")}`;
    const sent = newPublicId("user");
    const skipped = newPublicId("user");
    const row = async (user: string, status: string, ageMinutes: number) => {
      const ntf = fromPublicId("notification", newPublicId("notification"));
      await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
        await em.execute(
          `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, data, actions, mandatory, in_inbox, dedupe_key, created_at)
           VALUES (?::uuid, ?::uuid, ?::uuid, 'general', 'x', 'Title', 'Body', '{}', '[]', false, true, ?, now())`,
          [ntf, t, fromPublicId("user", user), `aca-2211:${ntf}`],
        );
        await em.execute(
          `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status, attempts, send_at, created_at, updated_at, to_hash)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'sms', 'instant', ?, '[]', now(),
                   now() - make_interval(mins => ?), now(), ?)`,
          [
            fromPublicId("delivery", newPublicId("delivery")),
            t,
            ntf,
            fromPublicId("user", user),
            status,
            ageMinutes,
            hash,
          ],
        );
      });
    };
    const sender = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) => stopSender(em, hash));
    // Only a STOP-skipped delivery: nobody is opted out by name.
    await row(skipped, "skipped", 1);
    expect(await sender()).toBeNull();
    // An older text the provider took, then the newer skipped one: the sent member, not the other.
    await row(sent, "sent", 10);
    expect(await sender()).toBe(sent);
  });

  it("a BYO authentication failure pauses SMS (7.7)", async () => {
    fake();
    answer = () => new Response(JSON.stringify({ code: 20003 }), { status: 401 });
    await notifications.syncMarketingConsent(
      {
        records: [
          { userId: guardian2, channel: "sms", value: "opt_in", at: new Date().toISOString() },
        ],
      },
      { authData: W.owner },
    );
    await notifications.deliverMarketing(
      {
        intents: [
          {
            dedupeKey: `t:${idem()}`,
            recipientUserId: guardian2,
            channel: "sms",
            title: "x",
            body: "x",
            sendAt: NOON,
            data: { campaignId: "mca_y" },
          },
        ],
      },
      { authData: W.owner },
    );
    const v = await notifications.smsProviderConfig({ authData: W.owner });
    expect(v.status).toBe("paused");
    expect(v.pausedReason).toBe("twilio:20003");
    // ACA-2272: the admin's notice is made once the send's transaction is over, not inside it.
    const notices = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.find(NotificationRow, { kind: "provider_paused" }),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]?.category).toBe("account");
  });
});
