import { newPublicId, withTenant } from "@academorix/db";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { notifications, people } from "~encore/clients";

import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../academorix/academy/people/src/__tests__/testing";
import { missingKeyOutcome } from "../modules/notifications/services/channels.service";
import { dispatchDue, rememberTenant } from "../modules/notifications/services/core.service";
import {
  handleResendWebhook,
  svixSignature,
  verifySvix,
} from "../modules/notifications/actions/email-webhooks.action";
import { DeliveryRow, NotificationRow } from "../database/entities/entities";
import { onLeadMessage } from "../modules/notifications/listeners/lead-messages.listener";
import { getOrm } from "../database/orm";
import { emailSuppressed } from "../modules/notifications/services/suppressions.service";
import { ProviderError, setProviderFetchForTests } from "../modules/providers/services/sms.service";
import {
  templateText,
  whatsappCloud,
  whatsappSignature,
} from "../modules/providers/functions/whatsapp.function";
import {
  handleWhatsAppWebhook,
  verifySubscription,
} from "../modules/whatsapp/actions/whatsapp.action";
import {
  sendWhatsApp,
  setWhatsAppForTests,
} from "../modules/whatsapp/services/whatsapp-send.service";

/*
 * S.69 / S.70 / S.72 / S.74: a missing ResendApiKey fails loudly outside local / test; the
 * Svix-signed Resend webhook (delivered / opened / clicked / hard bounce / complaint) with
 * suppression; the WhatsApp Cloud API port (template vs session, STOP / START, signed
 * statuses, lead messages) and per-academy channel availability. Every provider call goes to
 * a fake fetch; secrets are passed in — `encore test` needs none.
 */

const RESEND_SECRET = `whsec_${Buffer.from("resend-test-signing-key-0123456789").toString("base64")}`;
const WA = { accessToken: "wa-test-token", appSecret: "wa-test-app-secret", phoneNumberId: "1055" };

interface Call {
  url: string;
  body: Record<string, unknown>;
}
let calls: Call[] = [];
let failNext: { code: number; status: number } | null = null;
let wamidSeq = 0;
function fakeMeta() {
  calls = [];
  setProviderFetchForTests(async (url, init) => {
    calls.push({ url, body: JSON.parse(String(init.body ?? "{}")) as Record<string, unknown> });
    if (failNext) {
      const f = failNext;
      failNext = null;
      return new Response(JSON.stringify({ error: { code: f.code } }), { status: f.status });
    }
    // Unique across tests: a status callback finds its delivery by this id, and two deliveries
    // dispatched in different tests must not share one.
    return new Response(JSON.stringify({ messages: [{ id: `wamid.test${++wamidSeq}` }] }), {
      status: 200,
    });
  });
}
afterEach(() => {
  setProviderFetchForTests(null);
  setWhatsAppForTests(undefined);
});

const signedResend = (payload: unknown, now = Date.now()) => {
  const rawBody = JSON.stringify(payload);
  const id = `msg_${Math.random().toString(36).slice(2)}`;
  const ts = String(Math.floor(now / 1000));
  return {
    url: "https://api.example.test/notifications/webhooks/resend",
    headers: {
      "svix-id": id,
      "svix-timestamp": ts,
      "svix-signature": `v1,${svixSignature(RESEND_SECRET, id, ts, rawBody)}`,
    },
    rawBody,
  };
};

const signedMeta = (payload: unknown) => {
  const rawBody = JSON.stringify(payload);
  return {
    headers: { "x-hub-signature-256": `sha256=${whatsappSignature(WA.appSecret, rawBody)}` },
    rawBody,
  };
};

const inbound = (from: string, text: string) =>
  signedMeta({
    entry: [{ changes: [{ value: { messages: [{ from, type: "text", text: { body: text } }] } }] }],
  });

let W: TestWorld;
let guardian: string;
/*
 * This file's guardian has a number of its own. The `draft()` fixture number is every test world's
 * guardian, and a WhatsApp STOP acts in every academy: on the shared number another suite's academy
 * that messaged it would confirm too, and this file's STOP would stop that suite's sends.
 */
const GUARDIAN_PHONE = "+971 50 444 7001";
const GUARDIAN_WA = "971504447001";

beforeAll(async () => {
  W = await buildTestWorld("dlv");
  const body = draft(W.teams.u10.id);
  body.guardians = [{ ...body.guardians[0]!, phone: GUARDIAN_PHONE }];
  guardian = (await people.createAthlete(body as never, { authData: W.frontDesk })).guardians[0]!
    .userId;
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    rememberTenant(em, W.tenantId),
  );
});

/** A notification + one delivery row on `channel` (status / providerRef as given). */
async function seedDelivery(
  channel: string,
  over: { status?: string; providerRef?: string | null; category?: string } = {},
) {
  const nid = newPublicId("notification");
  const did = newPublicId("delivery");
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
    em.create(NotificationRow, {
      id: nid as never,
      tenantId: W.tenantId as never,
      recipientUserId: guardian as never,
      category: over.category ?? "marketing",
      kind: "promotion",
      title: "Open day",
      body: "Open day on Saturday",
      athleteId: null,
      data: { sendId: "msd_test", campaignId: "mca_test" },
      deepLink: null,
      actions: [],
      mandatory: false,
      inInbox: true,
      dedupeKey: `seed:${nid}`,
      createdAt: now,
    });
    await em.flush();
    em.create(DeliveryRow, {
      id: did as never,
      tenantId: W.tenantId as never,
      notificationId: nid as never,
      recipientUserId: guardian as never,
      channel,
      mode: "instant",
      status: over.status ?? "queued",
      attempts: [],
      providerRef: over.providerRef ?? null,
      sendAt: now,
      nextRetryAt: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
  return did;
}

const deliveryRow = async (id: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) =>
    em.findOneOrFail(DeliveryRow, { id: id as never }),
  );

describe("email without ResendApiKey (S.69)", () => {
  it("fails loudly in a cloud environment, skips on a developer machine or in tests", () => {
    expect(missingKeyOutcome({ type: "production", cloud: "aws" }, "s", "…1")).toEqual({
      status: "failed",
      error: "not configured: ResendApiKey is not set",
    });
    expect(missingKeyOutcome({ type: "development", cloud: "encore" }, "s", "…1").status).toBe(
      "failed",
    );
    expect(missingKeyOutcome({ type: "development", cloud: "local" }, "s", "…1").status).toBe(
      "skipped",
    );
    expect(missingKeyOutcome({ type: "test", cloud: "local" }, "s", "…1").status).toBe("skipped");
  });
});

describe("Resend webhook (S.74)", () => {
  it("checks the Svix signature and its age", () => {
    const req = signedResend({ type: "email.delivered" });
    expect(verifySvix(RESEND_SECRET, req)).toBe(true);
    expect(verifySvix(`whsec_${Buffer.from("other").toString("base64")}`, req)).toBe(false);
    expect(verifySvix(RESEND_SECRET, { ...req, rawBody: `${req.rawBody} ` })).toBe(false);
    expect(verifySvix(RESEND_SECRET, req, Date.now() + 10 * 60_000)).toBe(false);
    expect(verifySvix(RESEND_SECRET, { ...req, headers: {} })).toBe(false);
  });

  it("answers 503 without the secret and 401 when unsigned, changing nothing", async () => {
    expect((await handleResendWebhook(signedResend({}), undefined)).status).toBe(503);
    const req = signedResend({ type: "email.delivered" });
    expect(
      (await handleResendWebhook({ ...req, headers: { "svix-id": "x" } }, RESEND_SECRET)).status,
    ).toBe(401);
  });

  it("marks delivered, then a hard bounce bounces the row and suppresses the address", async () => {
    const id = await seedDelivery("email", { status: "sent", providerRef: "re_email_1" });
    const tags = { tenant: W.tenantId, delivery: id };
    const ok = await handleResendWebhook(
      signedResend({ type: "email.delivered", data: { email_id: "re_email_1", tags } }),
      RESEND_SECRET,
    );
    expect(ok.status).toBe(200);
    expect((await deliveryRow(id)).status).toBe("delivered");
    for (const type of ["email.opened", "email.clicked"])
      expect(
        (
          await handleResendWebhook(
            signedResend({ type, data: { email_id: "re_email_1", tags } }),
            RESEND_SECRET,
          )
        ).status,
      ).toBe(200);
    // A soft bounce is Resend's to retry: nothing changes.
    await handleResendWebhook(
      signedResend({
        type: "email.bounced",
        data: {
          email_id: "re_email_1",
          tags,
          to: ["x@example.test"],
          bounce: { type: "Transient" },
        },
      }),
      RESEND_SECRET,
    );
    expect((await deliveryRow(id)).status).toBe("read");
    await handleResendWebhook(
      signedResend({
        type: "email.bounced",
        data: {
          email_id: "re_email_1",
          tags,
          to: ["Gone@Example.test"],
          bounce: { type: "Permanent" },
        },
      }),
      RESEND_SECRET,
    );
    const row = await deliveryRow(id);
    expect(row.status).toBe("bounced");
    expect(row.lastError).toBe("resend:hard_bounce");
    const s = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => ({
      any: await emailSuppressed(em, "gone@example.test", "schedule"),
      none: await emailSuppressed(em, "x@example.test", "schedule"),
      stored: await em.execute<{ to_hash: string }[]>(`SELECT to_hash FROM email_suppressions`),
    }));
    expect(s).toMatchObject({ any: "hard_bounce", none: null });
    expect(JSON.stringify(s.stored)).not.toContain("example.test");
  });

  it("a complaint suppresses marketing email only", async () => {
    const id = await seedDelivery("email", { status: "delivered", providerRef: "re_email_2" });
    await handleResendWebhook(
      signedResend({
        type: "email.complained",
        data: {
          email_id: "re_email_2",
          tags: { tenant: W.tenantId, delivery: id },
          to: ["spam@example.test"],
        },
      }),
      RESEND_SECRET,
    );
    const r = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => ({
      marketing: await emailSuppressed(em, "spam@example.test", "marketing"),
      service: await emailSuppressed(em, "spam@example.test", "payments"),
    }));
    expect(r).toEqual({ marketing: "complaint", service: null });
  });
});

describe("WhatsApp Cloud API port (S.70)", () => {
  it("builds template and session bodies, maps errors, verifies and parses webhooks", async () => {
    fakeMeta();
    await whatsappCloud.send(
      {
        to: "+971501112222",
        message: {
          kind: "template",
          name: "academy_update",
          language: "ar",
          params: ["A", "x\n\ny"],
        },
        callbackData: "ten_1:dlv_1",
      },
      WA,
    );
    expect(calls[0]!.url).toBe("https://graph.facebook.com/v21.0/1055/messages");
    expect(calls[0]!.body).toMatchObject({
      messaging_product: "whatsapp",
      to: "971501112222",
      type: "template",
      biz_opaque_callback_data: "ten_1:dlv_1",
      template: {
        name: "academy_update",
        language: { code: "ar" },
        components: [{ type: "body", parameters: [{ text: "A" }, { text: "x · y" }] }],
      },
    });
    expect(templateText("a\tb     c")).toBe("a · b c");
    for (const [code, status, expected] of [
      [190, 401, "AUTH"],
      [131026, 400, "RECIPIENT_INVALID"],
      [130429, 400, "RATE_LIMIT"],
      [131047, 400, "UNKNOWN"],
    ] as const) {
      failNext = { code, status };
      const e = await whatsappCloud
        .send(
          { to: "+971501112222", message: { kind: "text", body: "hi" }, callbackData: null },
          WA,
        )
        .catch((x: unknown) => x);
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).code).toBe(expected);
      expect((e as ProviderError).providerCode).toBe(`whatsapp:${code}`);
    }
    const req = signedMeta({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  { id: "wamid.9", status: "read", biz_opaque_callback_data: "ten_1:dlv_1" },
                ],
                messages: [
                  { id: "wamid.in1", from: "971500000001", type: "text", text: { body: "STOP" } },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(whatsappCloud.verifyWebhook(req, WA.appSecret)).toBe(true);
    expect(whatsappCloud.verifyWebhook(req, "other")).toBe(false);
    expect(whatsappCloud.parseWebhook(req.rawBody)).toEqual([
      {
        kind: "status",
        providerMessageId: "wamid.9",
        status: "read",
        callbackData: "ten_1:dlv_1",
        error: null,
      },
      { kind: "inbound", from: "+971500000001", text: "STOP", providerMessageId: "wamid.in1" },
    ]);
  });

  it("answers Meta's handshake only with the verify token", () => {
    const q = (t: string) =>
      new URLSearchParams({
        "hub.mode": "subscribe",
        "hub.verify_token": t,
        "hub.challenge": "42",
      });
    expect(verifySubscription(q("tok"), "tok")).toMatchObject({ status: 200, body: "42" });
    expect(verifySubscription(q("bad"), "tok").status).toBe(403);
    expect(verifySubscription(q("tok"), undefined).status).toBe(403);
  });

  it("is unavailable and fails loudly until configured; availability reaches the preference views", async () => {
    setWhatsAppForTests(null);
    const off = await notifications.notificationPreferences({ authData: W.owner });
    expect(off.channels.find((c) => c.channel === "whatsapp")?.available).toBe(false);
    const r = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      sendWhatsApp(em, {
        to: "+971500000009",
        text: "hi",
        academyName: "A",
        locale: "en",
        callbackData: null,
      }),
    );
    expect(r.outcome.status).toBe("failed");
    expect((r.outcome as { error: string }).error).toContain("WhatsAppAccessToken");
    setWhatsAppForTests(WA);
    const on = await notifications.notificationPreferences({ authData: W.owner });
    expect(on.channels.find((c) => c.channel === "whatsapp")?.available).toBe(true);
  });

  it("template outside the window, session text inside it; STOP stops and confirms, START resumes", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    const to = "+971500000777";
    const send = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        sendWhatsApp(em, {
          to,
          text: "Training at 6",
          academyName: "Elite",
          locale: "ar",
          callbackData: W.tenantId,
        }),
      );
    expect((await send()).outcome.status).toBe("sent");
    expect(calls[0]!.body.type).toBe("template");
    expect((await handleWhatsAppWebhook(inbound("971500000777", "Thanks"))).status).toBe(200);
    await send();
    expect(calls[1]!.body).toMatchObject({ type: "text", text: { body: "Training at 6" } });
    await handleWhatsAppWebhook(inbound("971500000777", "STOP"));
    expect(calls[2]!.body).toMatchObject({ type: "text", to: "971500000777" });
    const stopped = await send();
    expect(stopped.outcome.status).toBe("skipped");
    expect(calls).toHaveLength(3);
    await handleWhatsAppWebhook(inbound("971500000777", "START"));
    expect((await send()).outcome.status).toBe("sent");
    expect(
      (await handleWhatsAppWebhook({ headers: {}, rawBody: inbound("1", "STOP").rawBody })).status,
    ).toBe(401);
  });

  it("a STOP holds after the contact row was deleted (upsert, like the SMS STOP), also for a co-holder who was never messaged; START lifts it", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    const id = await seedDelivery("whatsapp");
    await dispatchDue(W.tenantId, { deliveryId: id });
    const { toHash } = await deliveryRow(id);
    expect(toHash).toHaveLength(64);
    const contact = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.execute<{ opted_out_at: Date | null; last_outbound_at: Date | null }[]>(
          `SELECT opted_out_at, last_outbound_at FROM whatsapp_contacts
            WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
          [toHash],
        ),
      );
    expect(await contact()).toHaveLength(1);
    // The row is gone (a purge, a restore, a manual clean-up): the delivery still names the number.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `DELETE FROM whatsapp_contacts
          WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
        [toHash],
      ),
    );
    expect(await contact()).toHaveLength(0);
    const before = calls.length;
    expect((await handleWhatsAppWebhook(inbound(GUARDIAN_WA, "STOP"))).status).toBe(200);
    const [stopped] = await contact();
    expect(stopped?.opted_out_at).not.toBeNull();
    expect(calls.length).toBe(before + 1); // the one confirmation, in the academy's name
    const again = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      sendWhatsApp(em, {
        to: `+${GUARDIAN_WA}`,
        text: "Training at 6",
        academyName: "Elite",
        locale: "en",
        callbackData: W.tenantId,
      }),
    );
    expect(again.outcome.status).toBe("skipped");
    expect(calls.length).toBe(before + 1);
    await handleWhatsAppWebhook(inbound(GUARDIAN_WA, "START"));
    expect((await contact())[0]?.opted_out_at).toBeNull();
    // The number two guardians share: the one who was messaged is erased (no row, no delivery
    // carries the hash any more) and the co-holder has not been messaged yet. The phone's STOP
    // is still recorded, with no confirmation from an academy that no longer holds the number,
    // and the send to the co-holder is refused until START.
    const shared = "+971509990000";
    const sharedHash = sha256Hex(shared);
    const sharedRow = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        em.execute<{ opted_out_at: Date | null }[]>(
          `SELECT opted_out_at FROM whatsapp_contacts
            WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
          [sharedHash],
        ),
      );
    const toCoHolder = async () =>
      withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
        sendWhatsApp(em, {
          to: shared,
          text: "Training at 6",
          academyName: "Elite",
          locale: "en",
          callbackData: W.tenantId,
        }),
      );
    expect(await sharedRow()).toHaveLength(0);
    const beforeShared = calls.length;
    expect((await handleWhatsAppWebhook(inbound("971509990000", "STOP"))).status).toBe(200);
    expect((await sharedRow())[0]?.opted_out_at).not.toBeNull();
    expect(calls.length).toBe(beforeShared);
    expect((await toCoHolder()).outcome.status).toBe("skipped");
    expect(calls.length).toBe(beforeShared);
    await handleWhatsAppWebhook(inbound("971509990000", "START"));
    expect((await sharedRow())[0]?.opted_out_at).toBeNull();
    // A second STOP: the row the first one wrote is not a message this academy sent.
    expect((await handleWhatsAppWebhook(inbound("971509990000", "STOP"))).status).toBe(200);
    expect((await sharedRow())[0]?.opted_out_at).not.toBeNull();
    expect(calls.length).toBe(beforeShared);
    expect((await toCoHolder()).outcome.status).toBe("skipped");
    await handleWhatsAppWebhook(inbound("971509990000", "START"));
    expect((await sharedRow())[0]?.opted_out_at).toBeNull();
    expect((await toCoHolder()).outcome.status).toBe("sent");
    // Now it has messaged the number: a STOP is confirmed once, in its name.
    expect((await handleWhatsAppWebhook(inbound("971509990000", "STOP"))).status).toBe(200);
    expect(calls.length).toBe(beforeShared + 2);
    expect(calls.at(-1)!.body).toMatchObject({ type: "text", to: "971509990000" });
    await handleWhatsAppWebhook(inbound("971509990000", "START"));
  });

  it("delivers a queued WhatsApp notification and applies signed status callbacks", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    const id = await seedDelivery("whatsapp");
    await dispatchDue(W.tenantId, { deliveryId: id });
    const sent = await deliveryRow(id);
    expect(sent).toMatchObject({
      status: "sent",
      provider: "whatsapp_cloud",
      accountModel: "managed",
    });
    expect(sent.toHash).toHaveLength(64);
    expect(calls[0]!.body).toMatchObject({
      to: GUARDIAN_WA,
      biz_opaque_callback_data: `${W.tenantId}:${id}`,
    });
    const status = (s: string) =>
      handleWhatsAppWebhook(
        signedMeta({
          entry: [
            {
              changes: [
                {
                  value: {
                    statuses: [
                      {
                        id: sent.providerRef,
                        status: s,
                        biz_opaque_callback_data: `${W.tenantId}:${id}`,
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }),
      );
    expect((await status("read")).status).toBe(200);
    expect((await deliveryRow(id)).status).toBe("read");
    // Out-of-order callbacks never move a row backwards.
    await status("delivered");
    await status("failed");
    expect((await deliveryRow(id)).status).toBe("read");
  });

  it("sends CRM lead messages over WhatsApp (S.70)", async () => {
    const msg = {
      version: 1 as const,
      dedupeKey: `lead.message:${newPublicId("event")}`,
      tenantId: W.tenantId,
      purpose: "service" as const,
      channel: "whatsapp" as const,
      body: "Thanks for your interest.\n\nSee you Saturday.",
      recipients: [
        { leadId: "led_1", name: "No Phone", email: "a@example.test", phone: null },
        { leadId: "led_2", name: "Huda Saleh", email: null, phone: "+971 50 000 0042" },
      ],
      sentByUserId: newPublicId("user"),
      occurredAt: new Date().toISOString(),
    };
    setWhatsAppForTests(null);
    expect(await onLeadMessage(msg)).toEqual({ sent: 0, skipped: 1, failed: 1 });
    setWhatsAppForTests(WA);
    fakeMeta();
    expect(await onLeadMessage(msg)).toEqual({ sent: 1, skipped: 1, failed: 0 });
    expect(calls[0]!.body).toMatchObject({ type: "template", to: "971500000042" });
  });

  it("skips CRM lead SMS when the academy has no verified provider", async () => {
    const msg = {
      version: 1 as const,
      dedupeKey: `lead.message:${newPublicId("event")}`,
      tenantId: W.tenantId,
      purpose: "service" as const,
      channel: "sms" as const,
      body: "See you Saturday.",
      recipients: [{ leadId: "led_3", name: "Huda", email: null, phone: "+971500000042" }],
      sentByUserId: newPublicId("user"),
      occurredAt: new Date().toISOString(),
    };
    expect(await onLeadMessage(msg)).toEqual({ sent: 0, skipped: 1, failed: 0 });
  });
});
