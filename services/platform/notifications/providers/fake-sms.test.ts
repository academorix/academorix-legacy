import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../../lib/fakes";
import { fakeSms } from "./fake-sms";
import { overrideSmsProvider, smsProvider, SMS_REGISTRY } from "./registry";
import { ProviderError } from "./sms";

const input = {
  to: "+97150000001",
  from: "ACADEMY",
  body: "Training 16:00",
  idempotencyKey: "k1",
  statusCallbackUrl: null,
};

describe("fakeSms", () => {
  afterEach(restoreAllFakes);

  it("records sends and asserts", async () => {
    const sms = fakeSms("twilio");
    expect(await smsProvider("twilio").send(input, {})).toEqual({
      providerMessageId: "fake_1",
      units: 1,
    });
    sms.assertSent({ to: input.to, contains: "16:00" });
    sms.assertSent({ from: "ACADEMY" });
    sms.assertSentCount(1);
    sms.assertNotSent({ to: "+97150000002" });
    expect(() => sms.assertNothingSent()).toThrow();
    expect(sms.sent()[0]?.body).toBe("Training 16:00");
  });

  it("failNext fails once with a ProviderError, then recovers", async () => {
    const sms = fakeSms("unifonic");
    sms.failNext("RATE_LIMIT");
    await expect(smsProvider("unifonic").send(input, {})).rejects.toMatchObject({
      code: "RATE_LIMIT",
    });
    sms.failNext("AUTH");
    await expect(smsProvider("unifonic").send(input, {})).rejects.toBeInstanceOf(ProviderError);
    await smsProvider("unifonic").send(input, {});
    sms.assertSentCount(1);
  });

  it("failWhen fails every matching send; respondWith scripts ids and units", async () => {
    const sms = fakeSms();
    sms.failWhen({ to: "+97150000009" }, "RECIPIENT_INVALID");
    for (let i = 0; i < 2; i++)
      await expect(
        smsProvider("twilio").send({ ...input, to: "+97150000009" }, {}),
      ).rejects.toMatchObject({ code: "RECIPIENT_INVALID" });
    sms.respondWith((_i, n) => ({ providerMessageId: `SM${n}`, units: 3 }));
    expect(await smsProvider("twilio").send(input, {})).toEqual({
      providerMessageId: "SM1",
      units: 3,
    });
  });

  it("keeps the real adapter's webhook parsing and sender checks", () => {
    fakeSms("twilio");
    expect(smsProvider("twilio").validateSender("+97150000001")).toBe(true);
    expect(smsProvider("twilio").credentialFields).toBe(SMS_REGISTRY.twilio.credentialFields);
  });

  it("restore puts the real provider back", () => {
    const sms = fakeSms("twilio");
    expect(smsProvider("twilio")).not.toBe(SMS_REGISTRY.twilio);
    sms.restore();
    expect(smsProvider("twilio")).toBe(SMS_REGISTRY.twilio);
  });

  it("restoreAllFakes undoes an override made without a fake", () => {
    overrideSmsProvider("twilio", { ...SMS_REGISTRY.twilio });
    expect(smsProvider("twilio")).not.toBe(SMS_REGISTRY.twilio);
    restoreAllFakes();
    expect(smsProvider("twilio")).toBe(SMS_REGISTRY.twilio);
  });
});
