import { afterEach, describe, expect, it } from "vitest";

import { fakeSms } from "../functions/fake-sms.function";
import { smsProvider } from "../functions/registry.function";
import { ProviderError } from "../services/sms.service";

const input = {
  to: "+97150000001",
  from: "ACADEMY",
  body: "Training 16:00",
  idempotencyKey: "k1",
  statusCallbackUrl: null,
};

describe("fakeSms", () => {
  let sms: ReturnType<typeof fakeSms>;
  afterEach(() => sms.restore());

  it("records sends and asserts", async () => {
    sms = fakeSms("twilio");
    await smsProvider("twilio").send(input, {});
    sms.assertSent({ to: input.to, contains: "16:00" });
    sms.assertSentCount(1);
    sms.assertNotSent({ to: "+97150000002" });
    expect(() => sms.assertNothingSent()).toThrow();
  });

  it("failNext fails once, then recovers", async () => {
    sms = fakeSms("unifonic");
    sms.failNext("RATE_LIMIT");
    await expect(smsProvider("unifonic").send(input, {})).rejects.toBeInstanceOf(ProviderError);
    await smsProvider("unifonic").send(input, {});
    sms.assertSentCount(1);
  });
});
