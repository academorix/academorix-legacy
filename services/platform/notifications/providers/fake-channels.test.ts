import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../../lib/fakes";
import { sendEmail, sendPush } from "../channels";
import { fakeEmail } from "./fake-email";
import { fakePush } from "./fake-push";
import { overrideWhatsAppProvider, whatsappCloud, whatsappProvider } from "./whatsapp";

const mail = {
  to: "guardian@example.invalid",
  subject: "Your sign-in code",
  html: "<p>Code 123456</p>",
  text: "Code 123456",
  idempotencyKey: "m1",
};

describe("fakeEmail", () => {
  afterEach(restoreAllFakes);

  it("sendEmail records instead of calling Resend, and asserts", async () => {
    const m = fakeEmail();
    const out = await sendEmail(mail);
    expect(out).toEqual({ status: "sent", providerRef: "fake_email_1" });
    m.assertSent({ to: mail.to, subject: "sign-in", contains: "123456" });
    m.assertNotSent({ to: "other@example.invalid" });
    m.assertSentCount(1);
    expect(() => m.assertNothingSent()).toThrow();
  });

  it("failNext answers the scripted outcome once (sendEmail never throws)", async () => {
    const m = fakeEmail();
    m.failNext("bounced", "resend:validation_error");
    expect(await sendEmail(mail)).toEqual({ status: "bounced", error: "resend:validation_error" });
    expect((await sendEmail(mail)).status).toBe("sent");
    m.failWhen({ to: "bad@example.invalid" }, "failed", "resend:network");
    expect(await sendEmail({ ...mail, to: "bad@example.invalid" })).toEqual({
      status: "failed",
      error: "resend:network",
    });
    m.assertSentCount(2);
  });

  it("restore puts the real transport back (no key in test ⇒ skipped)", async () => {
    const m = fakeEmail();
    m.restore();
    expect((await sendEmail(mail)).status).toBe("skipped");
  });
});

describe("fakePush", () => {
  afterEach(restoreAllFakes);
  const push = { tokens: ["ExponentPushToken[a]"], title: "Training", body: "16:00", data: {} };

  it("records and asserts", async () => {
    const p = fakePush();
    const out = await sendPush(push);
    expect(out).toMatchObject({ status: "sent", providerRef: "fake_push_1", deadTokens: [] });
    p.assertSent({ token: "ExponentPushToken[a]", title: "Training", contains: "16:00" });
    p.assertSentCount(1);
  });

  it("an empty token list is skipped before the transport, as in production", async () => {
    const p = fakePush();
    expect((await sendPush({ ...push, tokens: [] })).status).toBe("skipped");
    p.assertNothingSent();
  });

  it("failNext and markDead script the outcomes", async () => {
    const p = fakePush();
    p.failNext("failed", "expo:network");
    expect(await sendPush(push)).toMatchObject({ status: "failed", error: "expo:network" });
    p.markDead("ExponentPushToken[a]");
    expect(await sendPush(push)).toMatchObject({
      status: "bounced",
      error: "expo:DeviceNotRegistered",
      deadTokens: ["ExponentPushToken[a]"],
    });
  });
});

describe("whatsapp override seam", () => {
  afterEach(restoreAllFakes);

  it("swaps the send half only and restores", async () => {
    expect(whatsappProvider()).toBe(whatsappCloud);
    overrideWhatsAppProvider({ send: async () => ({ providerMessageId: "wamid.fake" }) });
    expect(
      await whatsappProvider().send(
        { to: "+97150000001", message: { kind: "text", body: "hi" }, callbackData: null },
        { accessToken: "t", appSecret: "s", phoneNumberId: "p" },
      ),
    ).toEqual({ providerMessageId: "wamid.fake" });
    restoreAllFakes();
    expect(whatsappProvider()).toBe(whatsappCloud);
  });
});
