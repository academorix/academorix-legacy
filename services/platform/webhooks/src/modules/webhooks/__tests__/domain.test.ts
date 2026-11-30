import { describe, expect, it } from "vitest";

import {
  afterAttempt,
  endpointUrlProblem,
  envelope,
  fromAthleteRegistered,
  fromAttendanceSubmitted,
  fromInvoiceChanged,
  isPublicAddress,
  MAX_ATTEMPTS,
  newSigningSecret,
  normalizeEvents,
  sign,
  verify,
} from "../functions/domain.function";

describe("webhook signing", () => {
  it("a receiver verifies what we sign, and nothing else", () => {
    const secret = newSigningSecret();
    const body = envelope("whm_1", {
      type: "webhook.test",
      occurredAt: "2026-10-17T00:00:00Z",
      data: {},
    });
    const signature = sign(secret, "whm_1", 1_700_000_000, body);
    expect(signature.startsWith("v1,")).toBe(true);
    const h = { id: "whm_1", timestamp: "1700000000", signature };
    expect(verify(secret, h, body, 1_700_000_010)).toBe(true);
    expect(verify(secret, h, body + " ", 1_700_000_010)).toBe(false);
    expect(verify(newSigningSecret(), h, body, 1_700_000_010)).toBe(false);
    expect(verify(secret, h, body, 1_700_001_000)).toBe(false); // outside the 5-minute window
  });

  it("matches the Standard Webhooks reference vector", () => {
    const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
    const body = '{"test": 2432232314}';
    expect(sign(secret, "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, body)).toBe(
      "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
    );
  });
});

describe("endpoint urls", () => {
  it.each([
    ["https://hooks.example.com/academorix", null],
    ["http://hooks.example.com/x", "url must use https"],
    ["https://user:pw@hooks.example.com/", "url must not contain credentials"],
    ["https://10.0.0.5/hook", "url must use a hostname, not an IP address"],
    ["https://[::1]/hook", "url must use a hostname, not an IP address"],
    ["https://localhost/hook", "url must be a public hostname"],
    ["https://printer.local/hook", "url must be a public hostname"],
    ["not a url", "url is not valid"],
  ])("%s", (url, problem) => expect(endpointUrlProblem(url)).toBe(problem));
});

describe("catalog mappers", () => {
  it("invoice events carry money and ids only; dunning steps are not public", () => {
    const base = {
      dedupeKey: "d1",
      tenantId: "ten_1",
      invoiceId: "inv_1",
      number: "INV-1",
      athleteId: "ath_1",
      payerUserId: "usr_payer",
      total: { amountMinor: 10_000, currency: "AED" },
      amountDue: { amountMinor: 0, currency: "AED" },
      dueOn: "2026-10-24",
      occurredAt: "2026-10-17T00:00:00Z",
    };
    const paid = fromInvoiceChanged({ ...base, kind: "paid" });
    expect(paid?.type).toBe("invoice.paid");
    expect(JSON.stringify(paid)).not.toContain("usr_payer");
    expect(fromInvoiceChanged({ ...base, kind: "reminder" })).toBeNull();
  });

  it("athlete.registered never carries the athlete's name or birth date", () => {
    const e = fromAthleteRegistered({
      dedupeKey: "d2",
      tenantId: "ten_1",
      scopeId: "scp_1",
      athleteId: "ath_1",
      athlete: { firstName: "Sara", lastName: "Ali", dateOfBirth: "2015-01-01" },
      enrollment: null,
      source: "create",
      occurredAt: "2026-10-17T00:00:00Z",
    } as Parameters<typeof fromAthleteRegistered>[0]);
    const s = JSON.stringify(e);
    expect(s).not.toContain("Sara");
    expect(s).not.toContain("2015-01-01");
  });

  it("keys are stable per source event", () => {
    const m = {
      dedupeKey: "attendance-submitted:sheet_1",
      tenantId: "ten_1",
      eventId: "evt_1",
      teamId: "tea_1",
      state: "submitted",
      counts: { present: 1, late: 0, absent: 0, excused: 0 },
      occurredAt: "2026-10-17T00:00:00Z",
    };
    expect(fromAttendanceSubmitted(m).key).toBe(fromAttendanceSubmitted(m).key);
  });
});

describe("retries and selection", () => {
  it("retries until the budget is spent", () => {
    expect(afterAttempt(1, true)).toBe("succeeded");
    expect(afterAttempt(1, false)).toBe("retrying");
    expect(afterAttempt(MAX_ATTEMPTS, false)).toBe("failed");
  });

  it("event selection is known, deduplicated and non-empty", () => {
    expect(normalizeEvents(["invoice.paid", "invoice.paid"])).toEqual(["invoice.paid"]);
    expect(normalizeEvents([])).toBe("select at least one event");
    expect(normalizeEvents(["athlete.deleted"])).toBe("unknown event type athlete.deleted");
  });
});

describe("isPublicAddress", () => {
  it("accepts public unicast addresses", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])
      expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("refuses private, loopback, link-local, metadata, mapped and malformed addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "64:ff9b::a00:1",
      "not-an-ip",
    ])
      expect(isPublicAddress(ip), ip).toBe(false);
  });
});
