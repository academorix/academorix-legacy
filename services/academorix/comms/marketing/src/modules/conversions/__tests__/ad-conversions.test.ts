import { describe, expect, it, vi } from "vitest";

import { signupConversion } from "../../../../../../../platform/identity/tenancy/src/modules/tenancy/functions/signup-conversion.function";
import {
  adConversionRequests,
  googleAdsConversionRequest,
  googleAdsRejected,
  googleAdsTokenRequest,
  sendAdConversions,
  type AdConfig,
} from "../listeners/ad-conversions.listener";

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

describe("Google Ads offline conversion", () => {
  const GOOGLE: AdConfig = {
    metaPixelId: "",
    ga4MeasurementId: "",
    googleAdsCustomerId: "123-456-7890",
    googleAdsConversionActionId: "987654321",
    googleAdsLoginCustomerId: "111-222-3333",
    googleAdsDeveloperToken: "developer-key-from-a-human",
  };
  const GCLID = "Cj0KCQjw_example-gclid_0123456789";
  const clicked = () => event({ advertising: true, gclid: GCLID })!;
  const withToken = { ...GOOGLE, googleAdsAccessToken: "access-minted" };

  it("keeps a well-formed gclid and drops anything else", () => {
    expect(clicked().gclid).toBe(GCLID);
    expect(event({ advertising: true, gclid: "x y; drop" })!.gclid).toBeNull();
    expect(event({ advertising: true })!.gclid).toBeNull();
  });

  it("builds nothing without consent, a click, the ids, the developer token or a token", () => {
    expect(googleAdsConversionRequest({ ...clicked(), advertising: false }, withToken)).toBeNull();
    expect(googleAdsConversionRequest({ ...clicked(), gclid: null }, withToken)).toBeNull();
    expect(
      googleAdsConversionRequest(clicked(), { ...withToken, googleAdsCustomerId: "" }),
    ).toBeNull();
    expect(
      googleAdsConversionRequest(clicked(), { ...withToken, googleAdsConversionActionId: "" }),
    ).toBeNull();
    expect(
      googleAdsConversionRequest(clicked(), { ...withToken, googleAdsDeveloperToken: undefined }),
    ).toBeNull();
    expect(googleAdsConversionRequest(clicked(), GOOGLE)).toBeNull();
    // The pure list carries Google Ads only once a token is in the config.
    expect(adConversionRequests(clicked(), GOOGLE)).toEqual([]);
    expect(adConversionRequests(clicked(), withToken).map((r) => r.provider)).toEqual([
      "google_ads",
    ]);
  });

  it("uploads the click with the shared dedupe id, the hashed email and consent", () => {
    const e = clicked();
    const r = googleAdsConversionRequest(e, withToken)!;
    expect(r.provider).toBe("google_ads");
    expect(r.url).toBe(
      "https://googleads.googleapis.com/v23/customers/1234567890:uploadClickConversions",
    );
    // Credentials travel in headers only: never in the URL or the body.
    expect(r.headers).toEqual({
      authorization: "Bearer access-minted",
      "developer-token": "developer-key-from-a-human",
      "login-customer-id": "1112223333",
    });
    const sentOpenly = r.url + JSON.stringify(r.body);
    expect(sentOpenly).not.toContain("access-minted");
    expect(sentOpenly).not.toContain("developer-key-from-a-human");
    expect(r.body).toEqual({
      conversions: [
        {
          gclid: GCLID,
          conversionAction: "customers/1234567890/conversionActions/987654321",
          conversionDateTime: "2026-10-21 10:00:00+00:00",
          orderId: e.eventId,
          userIdentifiers: [{ hashedEmail: e.emailSha256 }],
          consent: { adUserData: "GRANTED", adPersonalization: "DENIED" },
        },
      ],
      partialFailure: true,
      validateOnly: false,
    });
    const json = JSON.stringify(r.body);
    expect(json).not.toContain("@");
    expect(json).not.toContain(TENANT);
  });

  it("leaves out the manager header when there is no manager account", () => {
    const r = googleAdsConversionRequest(clicked(), {
      ...withToken,
      googleAdsLoginCustomerId: "",
    })!;
    expect(Object.keys(r.headers!)).toEqual(["authorization", "developer-token"]);
  });

  it("exchanges the refresh token with a form body", () => {
    const r = googleAdsTokenRequest({ clientId: "cid", clientSecret: "cs", refreshToken: "rt" });
    expect(r.url).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(new URLSearchParams(r.body))).toEqual({
      grant_type: "refresh_token",
      client_id: "cid",
      client_secret: "cs",
      refresh_token: "rt",
    });
  });

  it("reads a refused row from a 200, but not a conversion Google already holds", () => {
    expect(googleAdsRejected({ results: [{}] })).toBe(false);
    expect(googleAdsRejected(null)).toBe(false);
    expect(googleAdsRejected({ partialFailureError: { code: 3, message: "expired click" } })).toBe(
      true,
    );
    expect(
      googleAdsRejected({
        partialFailureError: {
          details: [
            { errors: [{ errorCode: { conversionUploadError: "ORDER_ID_ALREADY_EXISTS" } }] },
          ],
        },
      }),
    ).toBe(false);
  });

  it("mints a token only after the claim and sends once per event id", async () => {
    const fetch = ok();
    const claims = memoryClaims();
    const mint = vi.fn(async () => "access-minted");
    const deps = {
      fetch: fetch as unknown as typeof globalThis.fetch,
      ...claims,
      googleAdsAccessToken: mint,
    };
    expect(await sendAdConversions(clicked(), GOOGLE, deps)).toEqual(["google_ads"]);
    expect(await sendAdConversions(clicked(), GOOGLE, deps)).toEqual([]);
    expect(mint).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    // No click, no call: nothing is minted or claimed.
    const none = memoryClaims();
    expect(
      await sendAdConversions(event({ advertising: true })!, GOOGLE, { ...deps, ...none }),
    ).toEqual([]);
    expect(none.claim).not.toHaveBeenCalled();
  });

  it("releases the claim when the token or the row is refused, so the retry sends it", async () => {
    const claims = memoryClaims();
    const fetch = ok();
    await expect(
      sendAdConversions(clicked(), GOOGLE, {
        fetch: fetch as unknown as typeof globalThis.fetch,
        ...claims,
        googleAdsAccessToken: async () => {
          throw new Error("refresh refused: rt-value");
        },
      }),
    ).rejects.toThrow(/^google_ads conversion failed \(401\)$/);
    expect(fetch).not.toHaveBeenCalled();
    expect(claims.held.size).toBe(0);

    const refused = vi.fn(
      async () =>
        new Response(JSON.stringify({ partialFailureError: { code: 3 } }), { status: 200 }),
    );
    await expect(
      sendAdConversions(clicked(), GOOGLE, {
        fetch: refused as unknown as typeof globalThis.fetch,
        ...claims,
        googleAdsAccessToken: async () => "access-minted",
      }),
    ).rejects.toThrow(/google_ads conversion failed \(422\)/);
    expect(claims.held.size).toBe(0);
  });
});
