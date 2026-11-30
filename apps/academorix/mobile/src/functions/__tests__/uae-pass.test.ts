import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Linking: { canOpenURL: vi.fn() } }));

import {
  isUaePassInstalled,
  UAE_PASS_ACR_APP,
  UAE_PASS_ACR_WEB,
  uaePassAcr,
  uaePassRefusalNotice,
  uaePassSignInParams,
} from "../uae-pass.function";

describe("uae pass", () => {
  it("picks acr by install state", () => {
    expect(uaePassAcr(true)).toBe(UAE_PASS_ACR_APP);
    expect(uaePassAcr(false)).toBe(UAE_PASS_ACR_WEB);
  });
  it("detects the staging app and survives probe errors", async () => {
    expect(await isUaePassInstalled(async (u) => u === "uaepassstg://")).toBe(true);
    expect(
      await isUaePassInstalled(async () => {
        throw new Error("x");
      }),
    ).toBe(false);
  });
  it("asks for UAE PASS pages in the app's language (16.4)", () => {
    expect(uaePassSignInParams("ar", true)).toEqual({
      acr_values: UAE_PASS_ACR_APP,
      ui_locales: "ar",
    });
    expect(uaePassSignInParams("ru", false)).toEqual({
      acr_values: UAE_PASS_ACR_WEB,
      ui_locales: "en",
    });
  });
  it("names the upgrade notice for an SOP1 refusal only (16.4)", () => {
    expect(uaePassRefusalNotice("academorix://uaepass-callback?error=uaepass_sop1")).toEqual({
      title: "identity.uaePass.sop1.title",
      body: "identity.uaePass.sop1.body",
    });
    expect(uaePassRefusalNotice("academorix://uaepass-callback?error=access_denied")).toBeNull();
    expect(uaePassRefusalNotice("not a url")).toBeNull();
  });
});
