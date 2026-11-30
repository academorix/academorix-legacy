import { INTEGRATIONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { localeTextProblems, providerProblems } from "../functions/provider-rule.function";
import {
  OWNER_STATUS,
  PROVIDERS,
  PROVIDER_GROUPS,
  SUBPROCESSOR_FROM_CODE,
  ownerDisagreements,
  productStatus,
} from "../functions/provider-catalogue.function";

/*
 * Providers: the product status is read from the code (locked); the owner's rules are checked
 * against it and every gap is listed, never overridden.
 */

describe("provider catalogue", () => {
  it("every provider is in a known group and keys are unique", () => {
    expect(new Set(PROVIDERS.map((p) => p.key)).size).toBe(PROVIDERS.length);
    for (const p of PROVIDERS) expect(PROVIDER_GROUPS).toContain(p.group);
    for (const g of PROVIDER_GROUPS) expect(PROVIDERS.some((p) => p.group === g)).toBe(true);
  });

  it("a provider with an integrations entry takes its status from it (soon = coming)", () => {
    for (const p of PROVIDERS.filter((x) => x.integration)) {
      const i = INTEGRATIONS.find((x) => x.id === p.integration);
      expect(i, `${p.key} points at a missing integration`).toBeTruthy();
      expect(productStatus(p)).toBe(i!.soon ? "coming" : "live");
    }
  });

  it("matches the owner's rules (updated 2026-11-16), so there is no gap to report", () => {
    // WhatsApp is Coming and Google Calendar is Live (the integrations catalogue says the same);
    // Resend is OUR email provider (Live, declared) and connecting your own Resend is Coming.
    expect(ownerDisagreements()).toEqual([]);
    const status = (key: string) => productStatus(PROVIDERS.find((p) => p.key === key)!);
    expect(status("whatsapp")).toBe("coming");
    expect(status("google_calendar")).toBe("live");
    expect(status("resend")).toBe("live");
    expect(status("resend_byo")).toBe("coming");
  });

  it("there is no intercom provider (owner: Intercom is out); Stripe and Cloudflare are left to the operator (no code fact)", () => {
    expect(PROVIDERS.some((p) => p.key === "intercom")).toBe(false);
    expect(SUBPROCESSOR_FROM_CODE.intercom).toBeUndefined();
    expect(OWNER_STATUS.intercom).toBeUndefined();
    expect(SUBPROCESSOR_FROM_CODE.stripe).toBeUndefined();
    expect(SUBPROCESSOR_FROM_CODE.cloudflare).toBeUndefined();
  });

  it("the owner's list of providers shown as Live and Coming is covered, and the never-shown ones exist", () => {
    for (const key of Object.keys(OWNER_STATUS))
      expect(
        PROVIDERS.some((p) => p.key === key),
        key,
      ).toBe(true);
    expect(
      Object.entries(OWNER_STATUS)
        .filter(([, v]) => v === "never_shown")
        .map(([k]) => k)
        .sort(),
    ).toEqual(["buffer", "snapchat", "youtube", "zoho"]);
  });
});

describe("provider site fields", () => {
  it("per-language text is bounded and only en, ar, ru", () => {
    expect(localeTextProblems({ en: "ok" }, "wording", 80)).toEqual([]);
    expect(localeTextProblems({ fr: "x" }, "wording", 80).join()).toContain("not a language");
    expect(localeTextProblems({ en: "x".repeat(81) }, "wording", 80).join()).toContain(
      "at most 80",
    );
    expect(localeTextProblems("x", "wording", 80)).not.toEqual([]);
  });

  it("a subprocessor must say where it processes and why; anything else needs nothing", () => {
    expect(
      providerProblems({ subprocessor: false, processingLocation: null, purpose: {} }),
    ).toEqual([]);
    expect(
      providerProblems({ subprocessor: true, processingLocation: null, purpose: { en: "Email" } }),
    ).toEqual(["a subprocessor needs a processing location"]);
    expect(providerProblems({ subprocessor: true, processingLocation: "EU", purpose: {} })).toEqual(
      ["a subprocessor needs its purpose in English"],
    );
    expect(
      providerProblems({ subprocessor: true, processingLocation: "EU", purpose: { en: "Email" } }),
    ).toEqual([]);
  });
});
