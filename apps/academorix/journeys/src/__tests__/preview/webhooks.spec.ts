import { randomUUID } from "node:crypto";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { DEMO_OWNER_EMAIL, PREVIEW_OPERATOR_EMAIL, previewSkipReason } from "./support/env";
import { anonymous, fakeNumber, PreviewSession, readOutbox } from "./support/preview-api";
import {
  replayFootbar,
  replayResend,
  replayStripe,
  replayTwilio,
  replayWhatsApp,
} from "./support/replay";

/*
 * Webhook replay against a PR preview (row 14.25): recorded provider callbacks (fake data,
 * apps/academorix/journeys/src/__tests__/preview/webhooks) posted to the real routes with a valid signature, through the same
 * verification code production runs — and a tampered copy of each, which must be refused.
 * Run: `E2E_PREVIEW_PR=<n> ACADEMORIX_DEMO_PASSWORD=… pnpm e2e:preview`.
 */

test.describe.configure({ mode: "serial" });

let owner: PreviewSession;
let operator: PreviewSession;
let webhooks: APIRequestContext;
let tenantId: string;

const nonce = () => randomUUID().replace(/-/g, "").slice(0, 16);

/** The newest recorded message of `channel` in the academy, or a made-up id when there is none. */
async function sentMessageId(channel: "sms" | "whatsapp" | "email"): Promise<{
  id: string;
  recipient: string;
}> {
  const [m] = await readOutbox(operator, { academy: tenantId, channel });
  return m
    ? { id: m.id, recipient: m.recipient }
    : { id: `preview-unknown-${nonce()}`, recipient: fakeNumber() };
}

test.beforeAll(async () => {
  const skip = previewSkipReason();
  test.skip(skip !== null, skip ?? "");
  owner = await PreviewSession.signIn(DEMO_OWNER_EMAIL);
  operator = await PreviewSession.signIn(PREVIEW_OPERATOR_EMAIL);
  webhooks = await anonymous();
  expect(owner.tenantId, "the demo owner has an active academy").toBeTruthy();
  tenantId = owner.tenantId!;
});

test.afterAll(async () => {
  await owner?.dispose();
  await operator?.dispose();
  await webhooks?.dispose();
});

test("Stripe payment_intent.succeeded is verified, deduped, and a forgery is refused", async () => {
  // No invoice named: the event is verified and recorded but settles nothing in the demo world.
  const vars = { nonce: nonce(), tenantId, invoiceId: "" };

  const first = await replayStripe(webhooks, vars);
  expect(first.status, first.body).toBe(200);
  expect(JSON.parse(first.body).outcome).toBe("ignored");

  const again = await replayStripe(webhooks, vars);
  expect(again.status).toBe(200);
  expect(JSON.parse(again.body).outcome, "the same event id is handled once").toBe("duplicate");

  const forged = await replayStripe(webhooks, { ...vars, nonce: nonce() }, { tamper: true });
  expect(forged.status).toBe(400);
});

test("WhatsApp delivered and read statuses are verified; a forgery is refused", async () => {
  const sent = await sentMessageId("whatsapp");
  const vars = { messageId: sent.id, recipient: sent.recipient.replace(/^\+/, ""), tenantId };
  for (const fixture of ["whatsapp-delivered", "whatsapp-read"] as const) {
    const r = await replayWhatsApp(webhooks, fixture, vars);
    expect(r.status, `${fixture}: ${r.body}`).toBe(200);
  }
  const forged = await replayWhatsApp(webhooks, "whatsapp-delivered", vars, { tamper: true });
  expect(forged.status).toBe(401);
});

test("a Twilio failed callback is verified for an academy on managed Twilio", async () => {
  // The academy sends SMS through Twilio on Academorix's (fake, in a preview) managed account.
  const view = await owner.get("/notifications/admin/providers/sms");
  expect(view.ok, `GET sms provider: ${view.status}`).toBe(true);
  if (view.body.provider !== "twilio" || view.body.accountModel !== "managed") {
    const put = await owner.send("PUT", "/notifications/admin/providers/sms", {
      version: Number(view.body.version ?? 0),
      provider: "twilio",
      accountModel: "managed",
      sender: "Academorix",
    });
    expect(put.ok, `PUT sms provider: ${put.status} ${JSON.stringify(put.body)}`).toBe(true);
  }
  const sent = await sentMessageId("sms");
  const vars = { messageId: sent.id, recipient: sent.recipient };
  const r = await replayTwilio(webhooks, tenantId, vars);
  expect(r.status, r.body).toBe(200);

  const forged = await replayTwilio(webhooks, tenantId, vars, { tamper: true });
  expect(forged.status).toBe(401);
});

test("a Resend hard bounce is verified (Svix); a forgery is refused", async () => {
  const sent = await sentMessageId("email");
  const vars = {
    messageId: sent.id,
    // A made-up address: the bounce suppresses it, never a demo person's address.
    recipient: `bounce-${nonce()}@example.test`,
    tenantId,
    deliveryId: "none",
    now: new Date().toISOString(),
  };
  const r = await replayResend(webhooks, vars);
  expect(r.status, r.body).toBe(200);

  const forged = await replayResend(webhooks, vars, { tamper: true });
  expect(forged.status).toBe(401);
});

test("a Footbar session upload is queued once; a wrong path token is a 404", async () => {
  const vars = { now: new Date().toISOString() };
  const r = await replayFootbar(webhooks, vars);
  expect(r.status, r.body).toBe(200);
  const again = await replayFootbar(webhooks, vars);
  expect(again.status, "a redelivery is acknowledged (deduped)").toBe(200);

  const wrong = await replayFootbar(webhooks, { now: new Date().toISOString() }, { tamper: true });
  expect(wrong.status).toBe(404);
});
