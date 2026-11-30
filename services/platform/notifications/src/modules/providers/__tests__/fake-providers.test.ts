import { afterEach, describe, expect, it } from "vitest";

import { sendEmail } from "../../notifications/services/channels.service";
import { whatsappCredentials } from "../../whatsapp/services/whatsapp-send.service";
import { fakeEmail } from "../functions/fake-email.function";
import { fakeWhatsApp } from "../functions/fake-whatsapp.function";
import { ProviderError } from "../services/sms.service";
import { WINDOW_CLOSED, whatsappCloud, whatsappSender } from "../functions/whatsapp.function";

/* Row 14.25 (provider-fakes brief, step 2): the WhatsApp and email fakes. Fake data only. */

const mail = {
  to: "guardian@example.test",
  subject: "Invoice INV-1",
  html: "<p>Due 1 Nov</p>",
  text: "Due 1 Nov",
  idempotencyKey: "k1",
};

describe("fakeEmail", () => {
  let fake: ReturnType<typeof fakeEmail>;
  afterEach(() => fake.restore());

  it("records sends and asserts", async () => {
    fake = fakeEmail();
    expect(await sendEmail(mail)).toEqual({ status: "sent", providerRef: "fake_1" });
    fake.assertSent({ to: mail.to, subject: "Invoice", contains: "1 Nov" });
    fake.assertNotSent({ to: "other@example.test" });
    fake.assertSentCount(1);
    expect(() => fake.assertNothingSent()).toThrow();
  });

  it("scripts a bounce once, then sends", async () => {
    fake = fakeEmail();
    fake.failNext("bounced", { to: mail.to });
    expect((await sendEmail(mail)).status).toBe("bounced");
    expect((await sendEmail(mail)).status).toBe("sent");
    fake.assertSentCount(1);
  });

  it("restore puts the real adapter back (no key in `encore test`: skipped)", async () => {
    fake = fakeEmail();
    fake.restore();
    expect((await sendEmail(mail)).status).toBe("skipped");
    fake.assertNothingSent();
  });
});

describe("fakeWhatsApp", () => {
  let fake: ReturnType<typeof fakeWhatsApp>;
  afterEach(() => fake.restore());

  const input = {
    to: "+97150000001",
    message: {
      kind: "template" as const,
      name: "academy_update",
      language: "en",
      params: ["Elite", "Training 16:00"],
    },
    callbackData: null,
  };

  it("records sends, matches templates and texts, installs fake credentials", async () => {
    fake = fakeWhatsApp();
    expect(whatsappCredentials()).not.toBeNull();
    await whatsappSender().send(input, whatsappCredentials()!);
    await whatsappSender().send(
      { ...input, message: { kind: "text", body: "See you at 16:00" } },
      whatsappCredentials()!,
    );
    fake.assertSent({ to: input.to, template: "academy_update", contains: "16:00" });
    fake.assertSent({ template: null, contains: "See you" });
    fake.assertNotSent({ template: "other" });
    fake.assertSentCount(2);
  });

  it("scripts a closed window as a ProviderError with Meta's code", async () => {
    fake = fakeWhatsApp();
    fake.failNext({ code: "UNKNOWN", providerCode: WINDOW_CLOSED });
    const e = await whatsappSender()
      .send(input, whatsappCredentials()!)
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ProviderError);
    expect((e as ProviderError).providerCode).toBe(WINDOW_CLOSED);
    fake.assertNothingSent();
  });

  it("restore puts the real sender back and clears the fake credentials", () => {
    fake = fakeWhatsApp();
    fake.restore();
    expect(whatsappSender()).toBe(whatsappCloud);
  });
});
