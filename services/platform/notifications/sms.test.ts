import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { marketing, notifications, people, settings } from "~encore/clients";

import { idem } from "../../lib/testing";
import { buildTestWorld, draft, type TestWorld } from "../../academy/people/testing";
import { dispatchDue, sendDigests } from "./core";
import { onLeadMessage } from "./lead-messages";
import { DeliveryRow, NotificationRow } from "./entities";
import { getOrm } from "./orm";
import { setProviderFetchForTests, type WebhookRequest } from "./providers/sms";
import { twilio, twilioSignature } from "./providers/twilio";
import { whatsappSignature } from "./providers/whatsapp";
import { handleWhatsAppWebhook } from "./whatsapp";
import { setWhatsAppForTests } from "./whatsapp-send";
import { unifonic, unifonicSignature } from "./providers/unifonic";
import { handleSmsWebhook } from "./webhooks";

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
}
let calls: Call[] = [];
let answer: (c: Call) => Response = () => new Response("{}", { status: 200 });
function fake() {
  calls = [];
  setProviderFetchForTests(async (url, init) => {
    const c = { url, method: String(init.method ?? "GET"), body: String(init.body ?? "") };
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
        values: { accountSid: "AC123", authToken: TOKEN },
      },
      { authData: W.owner },
    );
    expect(v2.credentials.set).toBe(true);
    expect(v2.credentials.setAt).toBeTruthy();
    expect(JSON.stringify(v2)).not.toContain(TOKEN);
    expect(JSON.stringify(v2)).not.toContain("AC123");
    // The credential is a `secret` Setting Value: clients see "set", never the value, and the
    // pre-049 table holds nothing.
    const entry = await settings.effectiveValue(
      { key: "notifications.smsCredentials.twilio", scope: "tenant" },
      { authData: W.owner },
    );
    expect(entry.value).toBeNull();
    expect(entry.secret).toMatchObject({ set: true });
    expect(JSON.stringify(entry)).not.toContain(TOKEN);
    const legacy = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM provider_credentials`),
    );
    expect(legacy[0]!.n).toBe("0");
    // Only the declaring module reads the plaintext back.
    const own = await settings.readTenantSecret({
      caller: "notifications",
      tenantId: W.tenantId,
      key: "notifications.smsCredentials.twilio",
    });
    expect(JSON.parse(own.value ?? "{}")).toMatchObject({ authToken: TOKEN });
    await expect(
      settings.readTenantSecret({
        caller: "marketing",
        tenantId: W.tenantId,
        key: "notifications.smsCredentials.twilio",
      }),
    ).rejects.toMatchObject({ code: "permission_denied" });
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

  /** A transactional WhatsApp delivery for `guardian`, queued for dispatch. */
  async function seedWhatsApp() {
    const nid = newPublicId("notification");
    const did = newPublicId("delivery");
    const at = new Date();
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      em.create(NotificationRow, {
        id: nid as never,
        tenantId: W.tenantId as never,
        recipientUserId: guardian as never,
        category: "attendance",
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
        channel: "whatsapp",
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
    expect(body).toContain("Training moved to 6pm");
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

  const leadMsg = (over: {
    purpose?: "service" | "marketing";
    channel?: "sms" | "whatsapp";
    phone: string | null;
    body?: string;
  }) => ({
    version: 1 as const,
    dedupeKey: `lead.message:${newPublicId("event")}`,
    tenantId: W.tenantId,
    purpose: over.purpose ?? ("service" as const),
    channel: over.channel ?? ("sms" as const),
    body: over.body ?? "See you Saturday.",
    recipients: [{ leadId: "led_sms", name: "Huda Saleh", email: null, phone: over.phone }],
    sentByUserId: newPublicId("user"),
    occurredAt: new Date().toISOString(),
  });

  it("sends a CRM lead SMS through the verified provider; a marketing one ends with the STOP line (2.7)", async () => {
    fake();
    answer = twilioOk;
    expect(await onLeadMessage(leadMsg({ phone: "+971 50 000 0042" }))).toEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    });
    const first = new URLSearchParams(calls.filter((c) => c.method === "POST")[0]!.body);
    expect(first.get("To")).toBe("+971500000042");
    expect(first.get("Body")).toBe("See you Saturday.");
    expect(await onLeadMessage(leadMsg({ phone: null }))).toEqual({
      sent: 0,
      skipped: 1,
      failed: 0,
    });
    expect(await onLeadMessage(leadMsg({ phone: "not a number" }))).toEqual({
      sent: 0,
      skipped: 1,
      failed: 0,
    });
    await onLeadMessage(leadMsg({ phone: "+971500000043", purpose: "marketing" }));
    const promo = new URLSearchParams(calls.filter((c) => c.method === "POST")[1]!.body);
    expect(promo.get("Body")).toBe("See you Saturday.\nReply STOP to opt out");
  });

  it("a lead's STOP to the academy's SMS number is kept as a hash and later lead SMS skip it; START lifts it (2.7)", async () => {
    fake();
    answer = twilioOk;
    const stop = (text: string) => {
      const body = new URLSearchParams({
        MessageSid: `SMlead${++sid}`,
        SmsStatus: "received",
        From: "+971500000099",
        Body: text,
      });
      return handleSmsWebhook("twilio", W.tenantId, {
        url: WEBHOOK_URL,
        headers: { "x-twilio-signature": twilioSignature(TOKEN, WEBHOOK_URL, body) },
        rawBody: body.toString(),
      });
    };
    expect((await stop("STOP")).status).toBe(200);
    const stored = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ to_hash: string }[]>(`SELECT to_hash FROM sms_opt_outs WHERE to_hash = ?`, [
        sha256Hex("+971500000099"),
      ]),
    );
    expect(stored).toHaveLength(1);
    // Only the hash is kept, never the number.
    expect(JSON.stringify(stored)).not.toContain("971500000099");
    calls = [];
    expect(await onLeadMessage(leadMsg({ phone: "+971500000099" }))).toEqual({
      sent: 0,
      skipped: 1,
      failed: 0,
    });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    expect((await stop("START")).status).toBe(200);
    expect(await onLeadMessage(leadMsg({ phone: "+971500000099" }))).toEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    });
  });

  it("WhatsApp is a campaign channel: opt-in required, the marketing template outside the window, one unit (2.7)", async () => {
    setWhatsAppForTests(WA);
    fake();
    answer = (c) =>
      c.url.includes("graph.facebook.com")
        ? new Response(JSON.stringify({ messages: [{ id: `wamid.mkt${++sid}` }] }), { status: 200 })
        : twilioOk(c);
    const s = await marketing.marketingSettings({ authData: W.owner });
    await marketing.recordMarketingConsent(
      {
        idempotencyKey: idem(),
        userId: guardian,
        channels: ["whatsapp"],
        value: "opt_in",
        source: "console_staff",
        textVersion: s.consentTextVersion,
      },
      { authData: W.owner },
    );
    const out = await notifications.deliverMarketing(
      {
        intents: [
          {
            dedupeKey: `t:${idem()}`,
            recipientUserId: guardian,
            channel: "whatsapp",
            title: "Open day",
            body: "Open day Saturday\nReply STOP to opt out",
            sendAt: NOON,
            data: { campaignId: "mca_w", sendId: "msd_w" },
          },
          {
            dedupeKey: `t:${idem()}`,
            recipientUserId: guardian2,
            channel: "whatsapp",
            title: "Open day",
            body: "Open day",
            sendAt: NOON,
            data: { campaignId: "mca_w" },
          },
        ],
      },
      { authData: W.owner },
    );
    expect(out.results[0]).toMatchObject({ action: "send" });
    expect(out.results[1]).toMatchObject({ action: "skip", reason: "no_consent" });
    const wa = calls.filter((c) => c.url.includes("graph.facebook.com"));
    expect(wa).toHaveLength(1);
    const sent = JSON.parse(wa[0]!.body) as { type: string; template: { name: string } };
    expect(sent.type).toBe("template");
    expect(sent.template.name).toBe("academy_promotion");
    const row = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute<{ provider: string; units: number; status: string }[]>(
        `SELECT provider, units, status FROM deliveries WHERE channel = 'whatsapp' AND provider_ref LIKE 'wamid.mkt%'`,
      ),
    );
    expect(row).toEqual([{ provider: "whatsapp_cloud", units: 1, status: "sent" }]);
    // The transactional template stays the utility one.
    const id = await seedWhatsApp();
    await dispatchDue(W.tenantId, { deliveryId: id });
    const utility = JSON.parse(
      calls.filter((c) => c.url.includes("graph.facebook.com")).at(-1)!.body,
    ) as { template: { name: string } };
    expect(utility.template.name).toBe("academy_update");
  });

  it("a WhatsApp STOP from a guardian appends a WhatsApp opt-out in marketing (2.7)", async () => {
    setWhatsAppForTests(WA);
    fake();
    answer = twilioOk;
    const rawBody = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ from: "971501112222", type: "text", text: { body: "STOP" } }],
              },
            },
          ],
        },
      ],
    });
    const r = await handleWhatsAppWebhook({
      headers: { "x-hub-signature-256": `sha256=${whatsappSignature(WA.appSecret, rawBody)}` },
      rawBody,
    });
    expect(r.status).toBe(200);
    const v = await until(
      () => marketing.personMarketingConsent({ userId: guardian }, { authData: W.owner }),
      (x) => x.channels.find((c) => c.channel === "whatsapp")?.value === "opt_out",
    );
    expect(v.channels.find((c) => c.channel === "whatsapp")?.value).toBe("opt_out");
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
  });
});
