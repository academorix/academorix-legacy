import { INTEGRATIONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { localeTextProblems, providerProblems } from "./provider-rule";
import {
  OWNER_STATUS,
  PROVIDERS,
  PROVIDER_GROUPS,
  ownerDisagreements,
  productStatus,
} from "./provider-catalogue";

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

  it("matches the owner's rules except where the code differs, and the gaps are listed", () => {
    const gaps = Object.fromEntries(
      ownerDisagreements().map((d) => [d.key, `${d.code} (owner: ${d.owner})`]),
    );
    // The code's integrations catalogue marks WhatsApp and Resend `soon` (an academy connecting its OWN
    // account) and Calendar live; the owner's rules say the opposite. The code wins; the gap is reported.
    expect(gaps).toEqual({
      whatsapp: "coming (owner: live)",
      resend: "coming (owner: live)",
      google_calendar: "live (owner: coming)",
    });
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
