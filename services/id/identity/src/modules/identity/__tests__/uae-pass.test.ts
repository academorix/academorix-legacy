import { describe, expect, it, vi } from "vitest";

import { signInMethodFor } from "../../sign_in/functions/sign-in-method.function";
import {
  UAE_PASS_PROVIDER_ID,
  gateUaePassProfile,
  isVerifiedLevel,
  mapUaePassProfile,
  refusesUaePassProfile,
  sop1RefusalUrl,
  startsUaePassFlow,
  uaePassLevel,
  uaePassOAuth,
  uaePassRequestParams,
  verifiedNames,
} from "../services/uae-pass.service";

const WEB = "urn:safelayer:tws:policies:authentication:level:low";
const APP = "urn:digitalid:authentication:flow:mobileondevice";

describe("uae pass verification level (16.6)", () => {
  it("only SOP2/3 count as verified; unknown is SOP1", () => {
    expect(uaePassLevel("SOP3")).toBe("sop3");
    expect(uaePassLevel("SOP2")).toBe("sop2");
    expect(uaePassLevel("SOP1")).toBe("sop1");
    expect(uaePassLevel(undefined)).toBe("sop1");
    expect(uaePassLevel("visitor")).toBe("sop1");
    expect(isVerifiedLevel("sop2")).toBe(true);
    expect(isVerifiedLevel("sop1")).toBe(false);
    expect(isVerifiedLevel(null)).toBe(false);
  });
  it("takes EN / AR names from full or split fields", () => {
    expect(
      verifiedNames({ firstnameEN: "Sara", lastnameEN: "Ali", fullnameAR: " سارة علي " }),
    ).toEqual({
      en: "Sara Ali",
      ar: "سارة علي",
    });
    expect(verifiedNames({})).toEqual({ en: null, ar: null });
  });
});

describe("uae pass provider", () => {
  it("is off without both credentials", () => {
    expect(uaePassOAuth({ clientId: "x" })).toBeUndefined();
    expect(uaePassOAuth({ clientSecret: "x" })).toBeUndefined();
  });
  it("uses staging vs production hosts and Basic auth", () => {
    expect(uaePassOAuth({ clientId: "a", clientSecret: "b" }, false)?.tokenUrl).toBe(
      "https://stg-id.uaepass.ae/idshub/token",
    );
    const prod = uaePassOAuth({ clientId: "a", clientSecret: "b" }, true);
    expect(prod?.authorizationUrl).toBe("https://id.uaepass.ae/idshub/authorize");
    expect(prod?.authentication).toBe("basic");
  });
  it("defaults to the web level and English pages", () => {
    const cfg = uaePassOAuth({ clientId: "a", clientSecret: "b" }, false);
    expect(cfg?.authorizationUrlParams).toEqual({ acr_values: WEB, ui_locales: "en" });
  });
  it("maps the profile and never carries the Emirates ID", () => {
    const u = mapUaePassProfile({
      uuid: "u1",
      email: "a@b.ae",
      fullnameEN: "Sara Ali",
      idn: "784-1",
    });
    expect(u).toEqual({ id: "u1", name: "Sara Ali", email: "a@b.ae", emailVerified: true });
    expect(JSON.stringify(u)).not.toContain("784");
  });
});

describe("uae pass ui_locales (16.4)", () => {
  it("follows the caller's language: ar from an Arabic UI, en otherwise", () => {
    expect(uaePassRequestParams({ ui_locales: "ar" })).toEqual({
      acr_values: WEB,
      ui_locales: "ar",
    });
    expect(uaePassRequestParams({ ui_locales: "ar-AE" }).ui_locales).toBe("ar");
    expect(uaePassRequestParams({ ui_locales: "ru" }).ui_locales).toBe("en");
    expect(uaePassRequestParams(undefined)).toEqual({ acr_values: WEB, ui_locales: "en" });
  });
  it("keeps only the two allowed keys and the allowed levels", () => {
    const p = uaePassRequestParams({
      ui_locales: "ar",
      acr_values: "urn:something:else",
      prompt: "none",
      login_hint: "x",
    });
    expect(p).toEqual({ acr_values: WEB, ui_locales: "ar" });
    expect(uaePassRequestParams({ acr_values: APP }).acr_values).toBe(APP);
    expect(uaePassRequestParams({ ui_locales: 7 }).ui_locales).toBe("en");
  });
  it("matches only UAE PASS sign-in and link starts", () => {
    expect(startsUaePassFlow("/sign-in/social", { provider: "uaepass" })).toBe(true);
    expect(startsUaePassFlow("/link-social", { provider: "uaepass" })).toBe(true);
    expect(startsUaePassFlow("/sign-in/social", { provider: "google" })).toBe(false);
    expect(startsUaePassFlow("/callback/uaepass", { provider: "uaepass" })).toBe(false);
    expect(startsUaePassFlow(undefined, undefined)).toBe(false);
  });
});

describe("uae pass SOP1 gate (16.4)", () => {
  it("refuses SOP1 and unknown user types, accepts SOP2/3", () => {
    expect(refusesUaePassProfile({ userType: "SOP1" })).toBe(true);
    expect(refusesUaePassProfile({})).toBe(true);
    expect(refusesUaePassProfile({ userType: "SOP2" })).toBe(false);
    expect(refusesUaePassProfile({ userType: "sop3" })).toBe(false);
  });
  it("puts error=uaepass_sop1 on the flow's error URL", () => {
    expect(sop1RefusalUrl("https://c.test/me/security?uaepass=error")).toBe(
      "https://c.test/me/security?uaepass=error&error=uaepass_sop1",
    );
    expect(sop1RefusalUrl("https://c.test/sign-in")).toBe(
      "https://c.test/sign-in?error=uaepass_sop1",
    );
    expect(sop1RefusalUrl("/auth/error")).toBe("/auth/error?error=uaepass_sop1");
    expect(sop1RefusalUrl("/x?a=1#h")).toBe("/x?a=1&error=uaepass_sop1#h");
  });
  it("ends an SOP1 callback on the error URL and records nothing", async () => {
    const record = vi.fn(async () => {});
    const refused = await gateUaePassProfile(
      { uuid: "u1", userType: "SOP1", email: "a@b.ae" },
      async () => "https://c.test/sign-in",
      record,
    ).then(
      () => null,
      (e: unknown) => e as { statusCode?: number; headers?: Headers },
    );
    expect(refused?.statusCode).toBe(302);
    expect(refused?.headers?.get("location")).toBe("https://c.test/sign-in?error=uaepass_sop1");
    expect(record).not.toHaveBeenCalled();
  });
  it("signs in SOP2/3 and records the level", async () => {
    const record = vi.fn(async () => {});
    const u = await gateUaePassProfile(
      { uuid: "u2", userType: "SOP2", email: "a@b.ae", fullnameEN: "Sara Ali" },
      async () => "https://c.test/sign-in",
      record,
    );
    expect(u.id).toBe("u2");
    expect(record).toHaveBeenCalledTimes(1);
  });
  it("outside a callback (account info) maps an SOP1 profile and records nothing", async () => {
    const record = vi.fn(async () => {});
    const u = await gateUaePassProfile({ uuid: "u3", userType: "SOP1" }, async () => null, record);
    expect(u.id).toBe("u3");
    expect(record).not.toHaveBeenCalled();
  });
});

describe("a UAE PASS session's sign-in method", () => {
  it("is uae_pass for the callback template under this plugin's provider id", () => {
    // sign-in-method.ts keeps the id as a literal (no plugin runtime there): held equal here.
    expect(signInMethodFor({ path: "/callback/:id", params: { id: UAE_PASS_PROVIDER_ID } })).toBe(
      "uae_pass",
    );
  });
});
