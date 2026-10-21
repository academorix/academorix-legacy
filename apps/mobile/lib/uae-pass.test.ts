import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Linking: { canOpenURL: vi.fn() } }));

import { isUaePassInstalled, UAE_PASS_ACR_APP, UAE_PASS_ACR_WEB, uaePassAcr } from "./uae-pass";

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
});
