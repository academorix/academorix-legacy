import { describe, expect, it, vi } from "vitest";

import { signupConversion } from "../../platform/tenancy/signup-conversion";
import { adConversionRequests, sendAdConversions, type AdConfig } from "./ad-conversions";

/*
 * Row 20.16: server-side ad conversions — consent first, hashed ids only, one send per provider
 * × event id, and nothing personal in what leaves.
 */

const TENANT = "ten_01HXAMPLE0000000000000000";
const EMAIL = "  Founder.Name@Example.COM ";
const CONFIG: AdConfig = {
  metaPixelId: "123456789",
  metaToken: "meta-token-from-a-human",
  ga4MeasurementId: "G-TEST123",
  ga4Secret: "ga4-secret-from-a-human",
};

const event = (attribution: Parameters<typeof signupConversion>[0]["attribution"]) =>
  signupConversion({
    tenantId: TENANT,
    email: EMAIL,
    occurredAt: "2026-10-21T10:00:00.000Z",
    attribution,
    userAgent: "Mozilla/5.0 test",
  });

const consented = () =>
  event({
    advertising: true,
    fbp: "fb.1.1729500000000.1234567890",
    fbc: "fb.1.1729500000000.AbC_dEf-123",
    gaClientId: "123456789.1729500000",
  })!;

function memoryClaims() {
  const held = new Set<string>();
  return {
    held,
    claim: vi.fn(async (p: string, id: string) => {
      if (held.has(`${p}:${id}`)) return false;
      held.add(`${p}:${id}`);
      return true;
    }),
    release: vi.fn(async (p: string, id: string) => void held.delete(`${p}:${id}`)),
  };
}

const ok = () => vi.fn(async () => new Response("{}", { status: 200 }));

describe("signupConversion (tenancy)", () => {
  it("builds nothing without an explicit Advertising yes", () => {
    expect(event(undefined)).toBeNull();
    expect(event({ advertising: false, fbp: "fb.1.1729500000000.1" })).toBeNull();
    // A truthy non-boolean is not a yes.
    expect(event({ advertising: "true" as unknown as boolean })).toBeNull();
  });

  it("hashes the normalised email and the tenant id; never carries either in plain", () => {
    const e = consented();
    expect(e.emailSha256).toMatch(/^[0-9a-f]{64}$/);
    // SHA-256 of "founder.name@example.com" — trimmed and lower-cased before hashing.
    expect(e.emailSha256).toBe(
      signupConversion({
        tenantId: TENANT,
        email: "founder.name@example.com",
        occurredAt: e.occurredAt,
        attribution: { advertising: true },
      })!.emailSha256,
    );
    expect(e.eventId).toMatch(/^[0-9a-f]{32}$/);
    const json = JSON.stringify(e);
    expect(json).not.toContain("@");
    expect(json.toLowerCase()).not.toContain("founder");
    expect(json).not.toContain(TENANT);
  });

  it("gives one academy one event id, and two academies two", () => {
    expect(consented().eventId).toBe(consented().eventId);
    const other = signupConversion({
      tenantId: "ten_01HOTHER00000000000000000",
      email: EMAIL,
      occurredAt: "2026-10-21T10:00:00.000Z",
      attribution: { advertising: true },
    })!;
    expect(other.eventId).not.toBe(consented().eventId);
  });

  it("drops malformed or injected click cookies", () => {
    const e = event({
      advertising: true,
      fbp: "fb.1.1729500000000.123; drop table",
      fbc: "someone@example.com",
      gaClientId: "GA1.1.123.456",
    })!;
    expect(e).toMatchObject({ fbp: null, fbc: null, gaClientId: null });
  });
});

describe("adConversionRequests", () => {
  it("is empty without consent, even when the event says otherwise downstream", () => {
    expect(adConversionRequests({ ...consented(), advertising: false }, CONFIG)).toEqual([]);
  });

  it("is empty when a provider's id or secret is missing", () => {
    expect(adConversionRequests(consented(), { metaPixelId: "", ga4MeasurementId: "" })).toEqual(
      [],
    );
    expect(
      adConversionRequests(consented(), { ...CONFIG, metaToken: undefined, ga4Secret: undefined }),
    ).toEqual([]);
  });

  it("sends Meta the pixel's dedupe id and hashed email; GA4 only with a client id", () => {
    const e = consented();
    const [meta, ga4] = adConversionRequests(e, CONFIG);
    expect(meta!.provider).toBe("meta");
    expect(meta!.url).not.toContain(CONFIG.metaToken!);
    expect(meta!.body.data).toEqual([
      expect.objectContaining({
        event_name: "CompleteRegistration",
        event_id: e.eventId,
        action_source: "website",
        user_data: {
          em: [e.emailSha256],
          fbp: e.fbp,
          fbc: e.fbc,
          client_user_agent: "Mozilla/5.0 test",
        },
      }),
    ]);
    expect(ga4!.provider).toBe("ga4");
    expect(ga4!.body).toMatchObject({
      client_id: e.gaClientId,
      consent: { ad_user_data: "GRANTED", ad_personalization: "DENIED" },
      user_data: { sha256_email_address: [e.emailSha256] },
    });
    expect(adConversionRequests({ ...e, gaClientId: null }, CONFIG).map((r) => r.provider)).toEqual(
      ["meta"],
    );
  });

  it("carries no personal data in plain (redaction)", () => {
    for (const r of adConversionRequests(consented(), CONFIG)) {
      const json = JSON.stringify(r.body);
      expect(json).not.toMatch(/[^\s"@]+@[^\s"@]+\.[a-z]+/i); // no email address
      expect(json).not.toContain(TENANT);
      expect(json.toLowerCase()).not.toContain("founder");
    }
  });
});

describe("sendAdConversions", () => {
  it("sends each provider once per event id across redelivery", async () => {
    const fetch = ok();
    const claims = memoryClaims();
    const deps = { fetch: fetch as unknown as typeof globalThis.fetch, ...claims };
    expect(await sendAdConversions(consented(), CONFIG, deps)).toEqual(["meta", "ga4"]);
    expect(await sendAdConversions(consented(), CONFIG, deps)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("calls nothing and claims nothing without consent", async () => {
    const fetch = ok();
    const claims = memoryClaims();
    const deps = { fetch: fetch as unknown as typeof globalThis.fetch, ...claims };
    expect(await sendAdConversions({ ...consented(), advertising: false }, CONFIG, deps)).toEqual(
      [],
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(claims.claim).not.toHaveBeenCalled();
  });

  it("releases a failed provider so the retry sends it, without resending the others", async () => {
    const claims = memoryClaims();
    const failing = vi.fn(async (url: string) =>
      url.includes("google-analytics")
        ? new Response("", { status: 500 })
        : new Response("{}", { status: 200 }),
    );
    await expect(
      sendAdConversions(consented(), CONFIG, {
        fetch: failing as unknown as typeof fetch,
        ...claims,
      }),
    ).rejects.toThrow(/ga4 conversion failed \(500\)/);
    expect(claims.held.size).toBe(1);

    const retry = ok();
    expect(
      await sendAdConversions(consented(), CONFIG, {
        fetch: retry as unknown as typeof fetch,
        ...claims,
      }),
    ).toEqual(["ga4"]);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("never puts a secret in the error it throws", async () => {
    const claims = memoryClaims();
    const down = vi.fn(async () => {
      throw new Error(`connect failed ${CONFIG.ga4Secret}`);
    });
    const err = await sendAdConversions(consented(), CONFIG, {
      fetch: down as unknown as typeof fetch,
      ...claims,
    }).catch((e: Error) => e);
    expect(String(err)).not.toContain(CONFIG.metaToken!);
    expect(String(err)).not.toContain(CONFIG.ga4Secret!);
  });
});
