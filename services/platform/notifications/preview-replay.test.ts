import { verifyStripeSignature } from "@academorix/backend-kit/stripe-signature";
import { parseWebhook } from "@academorix/footbar";
import { describe, expect, it } from "vitest";

import { PREVIEW_VALUES } from "../../lib/fakes";
import { verifySvix } from "./email-webhooks";
import { REPLAY_FIXTURES, replayFixture, ReplayParamError } from "./preview-replay";
import { whatsappCloud } from "./providers/whatsapp";
import { twilio } from "./providers/twilio";
import { buildReplay, testOpsAdmitted } from "./test-inbox";

const now = new Date("2026-10-16T10:00:00Z");
const ctx = { apiBaseUrl: "https://pr1-academorix.example.invalid", now };
const KEY = "k".repeat(40);

describe("webhook replay fixtures are signed so the real verifiers accept them", () => {
  it("stripe payment_intent.succeeded → platform endpoint, verified with the platform secret only", () => {
    const r = buildReplay("stripe.payment_intent.succeeded", { paymentIntentId: "pi_fake_1" }, ctx);
    expect(r.path).toBe("/webhooks/stripe");
    expect(
      verifyStripeSignature(
        r.body,
        r.headers["stripe-signature"],
        PREVIEW_VALUES.stripeWebhook,
        now,
      ),
    ).toBeNull();
    expect(
      verifyStripeSignature(
        r.body,
        r.headers["stripe-signature"],
        PREVIEW_VALUES.stripeConnectWebhook,
        now,
      ),
    ).not.toBeNull();
    const event = JSON.parse(r.body) as { type: string; data: { object: { id: string } } };
    expect(event.type).toBe("payment_intent.succeeded");
    expect(event.data.object.id).toBe("pi_fake_1");
  });

  it("stripe with an accountId goes to the Connect endpoint and its own secret; the event id is stable", () => {
    const a = buildReplay(
      "stripe.payment_intent.succeeded",
      { paymentIntentId: "pi_fake_1", accountId: "acct_fake_1" },
      ctx,
    );
    const b = buildReplay(
      "stripe.payment_intent.succeeded",
      { paymentIntentId: "pi_fake_1", accountId: "acct_fake_1" },
      { ...ctx, now: new Date(now.getTime() + 60_000) },
    );
    expect(a.path).toBe("/webhooks/stripe/connect");
    expect(
      verifyStripeSignature(
        a.body,
        a.headers["stripe-signature"],
        PREVIEW_VALUES.stripeConnectWebhook,
        now,
      ),
    ).toBeNull();
    expect((JSON.parse(a.body) as { id: string }).id).toBe(
      (JSON.parse(b.body) as { id: string }).id,
    );
  });

  it("stripe account.updated marks the account fully onboarded", () => {
    const r = buildReplay("stripe.account.updated", { accountId: "acct_fake_1" }, ctx);
    const o = (JSON.parse(r.body) as { data: { object: Record<string, unknown> } }).data.object;
    expect(o).toMatchObject({ id: "acct_fake_1", charges_enabled: true, payouts_enabled: true });
  });

  it("whatsapp statuses and inbound verify with the app secret and parse to events", () => {
    const status = buildReplay(
      "whatsapp.delivered",
      { messageId: "wamid.1", callbackData: "ten_x:del_y" },
      ctx,
    );
    expect(
      whatsappCloud.verifyWebhook(
        { headers: status.headers, rawBody: status.body },
        PREVIEW_VALUES.whatsappAppSecret,
      ),
    ).toBe(true);
    expect(
      whatsappCloud.verifyWebhook({ headers: status.headers, rawBody: status.body }, "wrong"),
    ).toBe(false);
    expect(whatsappCloud.parseWebhook(status.body)).toEqual([
      {
        kind: "status",
        providerMessageId: "wamid.1",
        status: "delivered",
        callbackData: "ten_x:del_y",
        error: null,
      },
    ]);
    const failed = buildReplay(
      "whatsapp.failed",
      { messageId: "wamid.1", callbackData: "ten_x:del_y", errorCode: 131026 },
      ctx,
    );
    expect(whatsappCloud.parseWebhook(failed.body)[0]).toMatchObject({
      status: "failed",
      error: "whatsapp:131026",
    });
    const inbound = buildReplay("whatsapp.inbound", { from: "+97150000001" }, ctx);
    expect(whatsappCloud.parseWebhook(inbound.body)).toEqual([
      { kind: "inbound", from: "+97150000001", text: "STOP" },
    ]);
  });

  it("twilio status is signed over the full URL and parses", () => {
    const r = buildReplay("twilio.failed", { tenantId: "ten_abc", messageSid: "SM1" }, ctx);
    const url = `${ctx.apiBaseUrl}${r.path}`;
    const creds = {
      accountSid: PREVIEW_VALUES.twilioAccountSid,
      authToken: PREVIEW_VALUES.twilioAuthToken,
    };
    const req = { url, headers: r.headers, rawBody: r.body };
    expect(twilio.verifyWebhook(req, creds)).toBe(true);
    expect(twilio.verifyWebhook({ ...req, url: `${url}x` }, creds)).toBe(false);
    expect(twilio.parseWebhook(req)).toEqual({
      kind: "status",
      providerMessageId: "SM1",
      status: "failed",
      units: 1,
    });
  });

  it("resend events are Svix-signed and carry the tenant + delivery tags", () => {
    const r = buildReplay(
      "resend.bounced",
      { emailId: "preview_email_1", tenantId: "ten_abc", deliveryId: "del_xyz" },
      ctx,
    );
    expect(
      verifySvix(
        PREVIEW_VALUES.resendWebhook,
        { headers: r.headers, rawBody: r.body },
        now.getTime(),
      ),
    ).toBe(true);
    expect(
      verifySvix("whsec_d3Jvbmc=", { headers: r.headers, rawBody: r.body }, now.getTime()),
    ).toBe(false);
    const ev = JSON.parse(r.body) as {
      type: string;
      data: { tags: Record<string, string>; bounce?: { type: string } };
    };
    expect(ev.type).toBe("email.bounced");
    expect(ev.data.tags).toEqual({ tenant: "ten_abc", delivery: "del_xyz" });
    expect(ev.data.bounce?.type).toBe("Permanent");
  });

  it("footbar session posts to the preview path token and parses", () => {
    const r = buildReplay("footbar.session.create", { userId: 7, sessionId: 90210 }, ctx);
    expect(r.path).toBe(
      `/integrations/footbar/webhook/${encodeURIComponent(PREVIEW_VALUES.footbarWebhookToken)}`,
    );
    expect(parseWebhook(r.body)).toMatchObject({
      ok: true,
      event: { kind: "session", userId: 7, sessionId: 90210 },
    });
  });

  it("every fixture documents its parameters and rejects a missing required one", () => {
    expect(new Set(REPLAY_FIXTURES.map((f) => f.id)).size).toBe(REPLAY_FIXTURES.length);
    for (const f of REPLAY_FIXTURES) expect(f.summary.length).toBeGreaterThan(5);
    for (const f of REPLAY_FIXTURES.filter((x) => x.params.some((p) => p.required)))
      expect(() => f.build({}, ctx), f.id).toThrow(ReplayParamError);
    expect(replayFixture("nope")).toBeUndefined();
  });

  it("an unknown fixture or a bad parameter is an invalid_argument", () => {
    expect(() => buildReplay("nope", {}, ctx)).toThrow(/unknown fixture/);
    expect(() => buildReplay("stripe.payment_intent.succeeded", {}, ctx)).toThrow(
      /paymentIntentId/,
    );
    expect(() => buildReplay("footbar.session.create", { userId: "x", sessionId: 1 }, ctx)).toThrow(
      /whole number/,
    );
  });

  it("contains no real-looking secret (fake data only)", () => {
    const all = REPLAY_FIXTURES.map((f) => {
      const params = Object.fromEntries(f.params.map((p) => [p.name, "1"]));
      return JSON.stringify(f.build({ ...params, tenantId: "ten_abc" }, ctx));
    }).join("\n");
    expect(all).not.toMatch(/sk_(live|test)_|rk_(live|test)_/);
  });
});

describe("the test-only endpoints' guard", () => {
  const env = (name: string, type: string, cloud: string) => ({ name, type, cloud });

  it("admits `encore test` and PR previews with the right key", () => {
    expect(testOpsAdmitted(env("local", "test", "local"), KEY, KEY)).toBe(true);
    expect(testOpsAdmitted(env("pr9", "ephemeral", "encore"), KEY, KEY)).toBe(true);
  });

  it("refuses staging, development, local run and production even with a valid key", () => {
    for (const e of [
      env("staging", "production", "aws"),
      env("staging", "development", "aws"),
      env("dev", "development", "encore"),
      env("local", "development", "local"),
      env("production", "production", "aws"),
    ])
      expect(testOpsAdmitted(e, KEY, KEY), JSON.stringify(e)).toBe(false);
  });

  it("refuses a wrong, short or missing key, and an unset secret matches nothing", () => {
    const e = env("pr9", "ephemeral", "encore");
    expect(testOpsAdmitted(e, `${KEY}x`, KEY)).toBe(false);
    expect(testOpsAdmitted(e, undefined, KEY)).toBe(false);
    expect(testOpsAdmitted(e, KEY, undefined)).toBe(false);
    expect(testOpsAdmitted(e, "", "")).toBe(false);
  });
});
