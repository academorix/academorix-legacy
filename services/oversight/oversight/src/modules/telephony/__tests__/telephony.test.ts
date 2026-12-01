import { describe, expect, it } from "vitest";

import {
  DESK_STATE_OF,
  PROVIDER_CALL_STATES,
  instructionProblem,
  maskCallerNumber,
  pickTelephonyVendor,
  providerStatusOf,
  type WebhookInput,
} from "../functions/telephony";
import { adapterFor } from "../functions/telephony-adapters";
import { FAKE_MARKER, FAKE_MARKER_HEADER } from "../functions/telephony-fake";
import { formParams, twilioSignature } from "../functions/telephony-twilio";
import { unifonicSignature } from "../functions/telephony-unifonic";

/* The call desk's telephony port (ACA-890, CTO decision of 26 Nov): Unifonic first, Twilio second. */

const NOW = Date.parse("2026-11-28T10:00:00Z");
const input = (over: Partial<WebhookInput>): WebhookInput => ({
  url: "https://api.example.test/oversight/calls/webhook/unifonic",
  headers: {},
  rawBody: "",
  now: NOW,
  ...over,
});

describe("vendor choice", () => {
  it("picks Unifonic first, then Twilio, then the fake only where fakes are allowed", () => {
    const both = { unifonicWebhookSecret: "u-secret", twilioAuthToken: "t-token" };
    expect(pickTelephonyVendor({ credentials: both, allowFake: false })).toBe("unifonic");
    expect(
      pickTelephonyVendor({ credentials: { twilioAuthToken: "t-token" }, allowFake: false }),
    ).toBe("twilio");
    expect(pickTelephonyVendor({ credentials: {}, allowFake: true })).toBe("fake");
    expect(pickTelephonyVendor({ credentials: {}, allowFake: false })).toBeNull();
    expect(
      pickTelephonyVendor({ credentials: { unifonicWebhookSecret: "" }, allowFake: false }),
    ).toBeNull();
  });

  it("says down without a vendor and degraded after repeated failures in the window", () => {
    expect(providerStatusOf({ vendor: null, failureTimes: [], now: NOW })).toBe("down");
    expect(providerStatusOf({ vendor: "unifonic", failureTimes: [], now: NOW })).toBe("up");
    const recent = [NOW - 1000, NOW - 2000, NOW - 3000];
    expect(providerStatusOf({ vendor: "unifonic", failureTimes: recent, now: NOW })).toBe(
      "degraded",
    );
    const old = [NOW - 600_000, NOW - 2000, NOW - 3000];
    expect(providerStatusOf({ vendor: "unifonic", failureTimes: old, now: NOW })).toBe("up");
  });

  it("maps every neutral state onto a desk state", () => {
    for (const s of PROVIDER_CALL_STATES) expect(DESK_STATE_OF[s]).toBeDefined();
    expect(DESK_STATE_OF.answered).toBe("open");
    expect(DESK_STATE_OF.completed).toBe("wrapping");
  });
});

describe("caller mask", () => {
  it("keeps the country code, two digits and the last four only", () => {
    expect(maskCallerNumber("+971501230047")).toBe("+971 50 ••• 0047");
    expect(maskCallerNumber("+966 55 123 4567")).toBe("+966 55 ••• 4567");
    expect(maskCallerNumber("+79161234567")).toBe("+7 91 ••• 4567");
  });

  it("answers null for a withheld or unreadable number, never the number", () => {
    expect(maskCallerNumber(null)).toBeNull();
    expect(maskCallerNumber("anonymous")).toBeNull();
    expect(maskCallerNumber("0501230047")).toBeNull();
    expect(maskCallerNumber("+9715")).toBeNull();
  });
});

describe("Unifonic adapter", () => {
  const secret = "unifonic-webhook-secret";
  const body = JSON.stringify({ event: "ringing", callId: "uc-123", from: "+971501230047" });
  const unifonic = adapterFor("unifonic");

  it("believes a Bearer secret or an HMAC signature and reads the event", () => {
    const viaBearer = unifonic.parseWebhook(
      input({ headers: { authorization: `Bearer ${secret}` }, rawBody: body }),
      { unifonicWebhookSecret: secret },
    );
    expect(viaBearer).toEqual({
      ok: true,
      events: [
        {
          vendor: "unifonic",
          providerCallId: "uc-123",
          state: "ringing",
          callerMasked: "+971 50 ••• 0047",
          at: NOW,
        },
      ],
    });
    const viaHmac = unifonic.parseWebhook(
      input({
        headers: { "x-unifonic-signature": unifonicSignature(secret, body) },
        rawBody: body,
      }),
      { unifonicWebhookSecret: secret },
    );
    expect(viaHmac.ok).toBe(true);
  });

  it("refuses a wrong secret, a missing credential and a malformed body", () => {
    expect(
      unifonic.parseWebhook(input({ headers: { authorization: "Bearer nope" }, rawBody: body }), {
        unifonicWebhookSecret: secret,
      }),
    ).toEqual({ ok: false, reason: "unauthenticated" });
    expect(
      unifonic.parseWebhook(
        input({ headers: { authorization: `Bearer ${secret}` }, rawBody: body }),
        {},
      ),
    ).toEqual({ ok: false, reason: "unauthenticated" });
    const bad = JSON.stringify({ event: "teleport", callId: "uc-1" });
    expect(
      unifonic.parseWebhook(
        input({ headers: { authorization: `Bearer ${secret}` }, rawBody: bad }),
        {
          unifonicWebhookSecret: secret,
        },
      ),
    ).toEqual({ ok: false, reason: "malformed" });
  });

  it("replies with the action the flow branches on", () => {
    expect(JSON.parse(unifonic.reply({ kind: "connect", agentRef: "agent_7" }).body)).toEqual({
      action: "connect",
      agent: "agent_7",
    });
    expect(JSON.parse(unifonic.reply({ kind: "hangup" }).body)).toEqual({ action: "hangup" });
    expect(() => unifonic.reply({ kind: "connect", agentRef: "<x>" })).toThrow();
  });
});

describe("Twilio adapter", () => {
  const token = "twilio-auth-token";
  const url = "https://api.example.test/oversight/calls/webhook/twilio";
  const sid = `CA${"0123456789abcdef".repeat(2)}`;
  const raw = new URLSearchParams({
    CallSid: sid,
    From: "+971501230047",
    CallStatus: "in-progress",
  }).toString();
  const twilio = adapterFor("twilio");

  it("checks X-Twilio-Signature over the URL and the sorted parameters", () => {
    const sig = twilioSignature(token, url, formParams(raw));
    const out = twilio.parseWebhook(
      input({ url, headers: { "x-twilio-signature": sig }, rawBody: raw }),
      {
        twilioAuthToken: token,
      },
    );
    expect(out).toEqual({
      ok: true,
      events: [
        {
          vendor: "twilio",
          providerCallId: sid,
          state: "answered",
          callerMasked: "+971 50 ••• 0047",
          at: NOW,
        },
      ],
    });
  });

  it("refuses a signature for another URL", () => {
    const sig = twilioSignature(token, `${url}?x=1`, formParams(raw));
    expect(
      twilio.parseWebhook(input({ url, headers: { "x-twilio-signature": sig }, rawBody: raw }), {
        twilioAuthToken: token,
      }),
    ).toEqual({ ok: false, reason: "unauthenticated" });
  });

  it("replies in TwiML and escapes what it writes", () => {
    expect(twilio.reply({ kind: "connect", agentRef: "agent_7" }).body).toContain(
      "<Dial><Client>agent_7</Client></Dial>",
    );
    expect(
      twilio.reply({ kind: "queue", holdSeconds: 10, redirectUrl: "https://x.test/a?b=1&c=2" })
        .body,
    ).toContain("https://x.test/a?b=1&amp;c=2");
    expect(twilio.reply({ kind: "hangup" }).contentType).toBe("text/xml");
  });
});

describe("fake adapter", () => {
  it("wants its marker header", () => {
    const fake = adapterFor("fake");
    const raw = JSON.stringify({ callId: "fake-1", state: "missed" });
    expect(fake.parseWebhook(input({ rawBody: raw }), {})).toEqual({
      ok: false,
      reason: "unauthenticated",
    });
    const out = fake.parseWebhook(
      input({ rawBody: raw, headers: { [FAKE_MARKER_HEADER]: FAKE_MARKER } }),
      {},
    );
    expect(out.ok && out.events[0]!.state).toBe("missed");
  });
});

describe("instructions", () => {
  it("bounds the hold and wants an https redirect", () => {
    expect(
      instructionProblem({ kind: "queue", holdSeconds: 0, redirectUrl: "https://x.test" }),
    ).toBe("holdSeconds");
    expect(
      instructionProblem({ kind: "queue", holdSeconds: 5, redirectUrl: "http://x.test" }),
    ).toBe("redirectUrl");
    expect(
      instructionProblem({ kind: "queue", holdSeconds: 5, redirectUrl: "https://x.test" }),
    ).toBeNull();
  });
});
