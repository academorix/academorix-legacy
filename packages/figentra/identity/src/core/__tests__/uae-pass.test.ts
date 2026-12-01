import { describe, expect, it } from "vitest";

import {
  isUaePassSop1Error,
  UAE_PASS_ACR_APP,
  UAE_PASS_ACR_WEB,
  uaePassAuthorizationParams,
  uaePassLogoutUrl,
  uaePassUiLocale,
} from "../uae-pass";

describe("uaePassLogoutUrl", () => {
  it("uses the environment's host and encodes the return address", () => {
    expect(uaePassLogoutUrl(true, "https://console.test/sign-in?x=1")).toBe(
      "https://id.uaepass.ae/idshub/logout?redirect_uri=https%3A%2F%2Fconsole.test%2Fsign-in%3Fx%3D1",
    );
    expect(uaePassLogoutUrl(false, "https://c.test/")).toMatch(/^https:\/\/stg-id\.uaepass\.ae\//);
  });
});

describe("uae pass language and level params", () => {
  it("asks for Arabic pages from an Arabic UI and English otherwise", () => {
    expect(uaePassUiLocale("ar")).toBe("ar");
    expect(uaePassUiLocale("ar-AE")).toBe("ar");
    expect(uaePassUiLocale("en")).toBe("en");
    expect(uaePassUiLocale("ru")).toBe("en");
    expect(uaePassUiLocale(undefined)).toBe("en");
  });
  it("sends the web level unless the app flow is asked for", () => {
    expect(uaePassAuthorizationParams("ar")).toEqual({
      acr_values: UAE_PASS_ACR_WEB,
      ui_locales: "ar",
    });
    expect(uaePassAuthorizationParams("en", UAE_PASS_ACR_APP).acr_values).toBe(UAE_PASS_ACR_APP);
  });
  it("recognises the SOP1 refusal code only", () => {
    expect(isUaePassSop1Error("uaepass_sop1")).toBe(true);
    expect(isUaePassSop1Error("signup_disabled")).toBe(false);
    expect(isUaePassSop1Error(null)).toBe(false);
  });
});
