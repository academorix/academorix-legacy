import { createHmac } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import {
  appleMissing,
  appleWebhookDeps,
  setAppleForTests,
} from "../../modules/ai_consent/functions/channels/apple";
import {
  fakeAppleProvider,
  handleAppleWebhook,
} from "../../modules/ai_consent/functions/channels/apple-rule";

/*
 * ACA-2739 — the Apple Messages for Business webhook's Encore side (Encore test: written, run by the
 * suite on ci-box, not by the builder). Under `encore test` the webhook secret is never read
 * (lib/secrets.ts) and no MSP is chosen (ACA-2757), so the webhook refuses everything until a test
 * sets a secret and a fake provider; then the real dedupe store (the cache) and the real linking
 * ports (channels/link.ts) answer an unknown sender with the shared ACA-2718 linking reply, once per
 * message, only in that person's conversation. The rules themselves (the signature, replay, the list
 * picker, approvals) are apple-rule.test.ts.
 */

const SECRET = "encore-test-apple-msp-webhook-secret";

const someone = () => `urn:mbid:enc-${Math.floor(Math.random() * 1e12).toString(36)}`;

const message = (sourceId: string, body: string, type = "text") =>
  JSON.stringify({
    id: `enc-${Math.floor(Math.random() * 1e12).toString(36)}`,
    type,
    sourceId,
    sentAt: new Date().toISOString(),
    locale: "en_US",
    body,
  });

const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

afterEach(() => setAppleForTests(undefined));

describe("apple webhook (Encore)", () => {
  it("names the secret and the provider as missing and refuses every request", async () => {
    expect(appleMissing()).toEqual([
      "AppleMessagesWebhookSecret",
      "messaging service provider (ACA-2757)",
    ]);
    const b = message(someone(), "hi");
    const r = await handleAppleWebhook(appleWebhookDeps, { signature: sign(b), body: b });
    expect(r.status).toBe(401);
  });

  it("an unknown sender gets one linking reply per message, in their own conversation", async () => {
    const provider = fakeAppleProvider();
    setAppleForTests({ secret: SECRET, provider });
    const from = someone();
    const b = message(from, "hello");
    const first = await handleAppleWebhook(appleWebhookDeps, { signature: sign(b), body: b });
    expect(first).toMatchObject({ status: 200, outcome: "unlinked", sent: 1 });
    expect(provider.sent[0]?.conversationId).toBe(from);
    const sent = provider.sent[0]?.message;
    expect(sent?.type === "text" ? sent.body : "").toMatch(/#r=[A-Za-z0-9_-]{43}/);
    // The same message again (the MSP resends): nothing more.
    const again = await handleAppleWebhook(appleWebhookDeps, { signature: sign(b), body: b });
    expect(again).toMatchObject({ status: 200, outcome: "duplicate", sent: 0 });
    expect(provider.sent).toHaveLength(1);
  });

  it("a wrong signature, a typing indicator or no provider sends nothing", async () => {
    const provider = fakeAppleProvider();
    setAppleForTests({ secret: SECRET, provider });
    const b = message(someone(), "hello");
    expect(
      (await handleAppleWebhook(appleWebhookDeps, { signature: sign(b, `${SECRET}-x`), body: b }))
        .status,
    ).toBe(401);
    const typing = message(someone(), "", "typing_start");
    expect(
      await handleAppleWebhook(appleWebhookDeps, { signature: sign(typing), body: typing }),
    ).toMatchObject({ status: 200, outcome: "not_a_message" });
    setAppleForTests({ secret: SECRET, provider: null });
    const c = message(someone(), "hello");
    expect(
      await handleAppleWebhook(appleWebhookDeps, { signature: sign(c), body: c }),
    ).toMatchObject({ status: 200, outcome: "not_configured" });
    expect(provider.sent).toHaveLength(0);
  });
});
