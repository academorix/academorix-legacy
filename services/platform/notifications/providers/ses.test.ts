import { afterEach, describe, expect, it, vi } from "vitest";

const logged: unknown[][] = [];
vi.mock("encore.dev/log", () => ({
  info: (...a: unknown[]) => void logged.push(a),
  warn: (...a: unknown[]) => void logged.push(a),
  error: (...a: unknown[]) => void logged.push(a),
  debug: (...a: unknown[]) => void logged.push(a),
}));

import { configFor } from "../../../lib/env-config";
import { emailRoute, sendEmail } from "../channels";
import type { EmailInput } from "./email";
import { fakeSes, FAKE_SES_CONFIG } from "./fake-ses";
import { buildMime, buildSesRequest, encodeWords, mapSesError, sesSend } from "./ses";
import { signV4 } from "./sigv4";

const base: EmailInput = {
  to: "parent@example.test",
  subject: "Your code",
  html: "<p>Hello</p>",
  text: "Hello",
  idempotencyKey: "k1",
};

describe("SigV4", () => {
  it("matches the worked example in AWS's signing documentation", () => {
    const h = signV4({
      method: "GET",
      host: "iam.amazonaws.com",
      path: "/",
      query: "Action=ListUsers&Version=2010-05-08",
      contentType: "application/x-www-form-urlencoded; charset=utf-8",
      body: "",
      region: "us-east-1",
      service: "iam",
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
      now: new Date("2015-08-30T12:36:00Z"),
    });
    expect(h.authorization).toContain(
      "Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
    );
  });
});

describe("provider selection is configuration", () => {
  it("defaults to resend in every environment", () => {
    for (const n of ["local", "test", "staging", "production"] as const)
      expect(configFor(n, "https://x.test").email.provider).toBe("resend");
    expect(configFor("production", "https://x.test").email.ses.region).toBe("me-central-1");
  });
  it("routes by config only, and never to the other provider", () => {
    const cfg = configFor("production", "https://x.test").email;
    const ses = emailRoute({ ...cfg, provider: "ses" }, { resendApiKey: "k" });
    expect(ses.provider).toBe("ses");
    expect(ses.missing).toBe("SesAccessKeyId or SesSecretAccessKey");
    expect(
      emailRoute({ ...cfg, provider: "ses" }, { sesAccessKeyId: "a", sesSecretAccessKey: "b" })
        .missing,
    ).toBeNull();
    const resend = emailRoute(cfg, { sesAccessKeyId: "a", sesSecretAccessKey: "b" });
    expect(resend.provider).toBe("resend");
    expect(resend.missing).toBe("ResendApiKey");
  });
});

describe("SES request", () => {
  let ses: ReturnType<typeof fakeSes>;
  afterEach(() => ses.restore());

  it("transactional mail: from, to, reply-to, subject, both bodies", async () => {
    ses = fakeSes();
    const out = await sendEmail({ ...base, replyTo: "visitor@example.test" });
    expect(out).toEqual({ status: "sent", providerRef: "ses_fake_1" });
    const r = ses.sent()[0]!;
    expect(r.url).toBe("https://email.me-central-1.amazonaws.com/v2/email/outbound-emails");
    expect(r.request.FromEmailAddress).toBe("Academorix <notifications@academorix.com>");
    expect(r.request.Destination).toEqual({ ToAddresses: ["parent@example.test"] });
    expect(r.request.ConfigurationSetName).toBe("academorix-test");
    expect(r.request.EmailTags).toBeUndefined();
    expect(r.mime).toContain("Reply-To: visitor@example.test\r\n");
    expect(r.mime).toContain("Subject: Your code\r\n");
    expect(r.mime).toContain(Buffer.from("<p>Hello</p>").toString("base64"));
    expect(r.mime).toContain(Buffer.from("Hello").toString("base64"));
    expect(r.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=.*\/me-central-1\/ses\//);
  });

  it("notification mail: academy name (Arabic), bcc, ics attachment, tags", async () => {
    ses = fakeSes();
    await sendEmail({
      ...base,
      subject: "تذكير بالتدريب",
      fromName: "أكاديمية النجوم",
      bcc: ["accounts@example.test"],
      attachments: [
        { filename: "session.ics", content: "QkVHSU4=", content_type: "text/calendar" },
      ],
      tags: { tenant: "ten_abc", delivery: "dlv.1 x" },
    });
    const r = ses.sent()[0]!;
    expect(r.request.FromEmailAddress).toMatch(
      /^=\?UTF-8\?B\?.*\?= <notifications@academorix.com>$/,
    );
    expect(r.request.FromEmailAddress).not.toContain("\n");
    expect(r.request.Destination.BccAddresses).toEqual(["accounts@example.test"]);
    expect(r.mime).not.toMatch(/^Bcc:/im);
    expect(r.mime).toContain("Subject: =?UTF-8?B?");
    expect(r.mime).toContain('Content-Disposition: attachment; filename="session.ics"');
    expect(r.mime).toContain('Content-Type: text/calendar; name="session.ics"');
    expect(r.mime).toContain("QkVHSU4=");
    expect(r.request.EmailTags).toEqual([
      { Name: "tenant", Value: "ten_abc" },
      { Name: "delivery", Value: "dlv_1_x" },
    ]);
  });

  it("marketing mail keeps the one-click unsubscribe headers", async () => {
    ses = fakeSes();
    await sendEmail({
      ...base,
      headers: {
        "List-Unsubscribe": "<https://api.example.test/u/abc>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        Subject: "injected",
        "X-Bad": "a\r\nBcc: evil@example.test",
      },
    });
    const m = ses.sent()[0]!.mime;
    expect(m).toContain("List-Unsubscribe: <https://api.example.test/u/abc>\r\n");
    expect(m).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n");
    expect(m).not.toContain("injected");
    expect(m).not.toMatch(/^Bcc:/im);
  });

  it("encodes long non-ASCII words without splitting characters", () => {
    const w = encodeWords("é".repeat(80));
    for (const part of w.split("\r\n ")) expect(part.length).toBeLessThanOrEqual(75);
    expect(buildMime(base)).toContain("MIME-Version: 1.0");
    expect(buildSesRequest(base, "").ConfigurationSetName).toBeUndefined();
  });
});

describe("SES errors map to ProviderError codes and outcomes", () => {
  let ses: ReturnType<typeof fakeSes>;
  afterEach(() => {
    ses.restore();
    logged.length = 0;
  });

  it.each([
    [403, "UnrecognizedClientException", "", "AUTH"],
    [
      400,
      "MessageRejected",
      "Email address is not verified. The following identities failed",
      "SENDER_INVALID",
    ],
    [400, "AccountSuspendedException", "", "SENDER_INVALID"],
    [400, "MessageRejected", "Illegal address", "RECIPIENT_INVALID"],
    [429, "TooManyRequestsException", "", "RATE_LIMIT"],
    [500, "InternalFailure", "", "UNKNOWN"],
  ])("%i %s -> %s", async (status, type, message, code) => {
    expect(mapSesError(status, type, message).code).toBe(code);
    ses = fakeSes();
    ses.failNext({ status, type, message });
    const out = await sendEmail(base);
    expect(out.status).toBe(code === "RECIPIENT_INVALID" ? "bounced" : "failed");
    expect((out as { error: string }).error).toMatch(new RegExp(`^ses:${code}:${type}$`));
  });

  it("an unreachable region is a provider error, with nothing sensitive logged", async () => {
    ses = fakeSes();
    ses.restore();
    const { setProviderFetchForTests } = await import("./sms");
    setProviderFetchForTests(async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    });
    const { sesEmail } = await import("./ses");
    const out = await sesEmail.send(base, FAKE_SES_CONFIG);
    setProviderFetchForTests(null);
    expect(out).toEqual({ status: "failed", error: "ses:region_unavailable" });
    const bad = await sesEmail.send(base, { ...FAKE_SES_CONFIG, region: "evil.example/x" });
    expect(bad).toEqual({ status: "failed", error: "ses:bad_region" });
    const text = JSON.stringify(logged);
    for (const s of [
      "parent@example.test",
      "Hello",
      FAKE_SES_CONFIG.secretAccessKey,
      FAKE_SES_CONFIG.accessKeyId,
    ])
      expect(text).not.toContain(s);
    void sesSend;
  });
});
