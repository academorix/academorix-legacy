import { describe, expect, it } from "vitest";

import { computeTheme, EMPTY_TENANT_THEME, toHex, toOklch } from "../src";
import { applyThemeColor, themeColor } from "../src/core/web";
import { defs } from "../src/testing/fixtures";

describe("themeColor", () => {
  it("is the ground as hex, different in light and dark", () => {
    const out = computeTheme(null, null, defs);
    expect(themeColor(out, "light")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(themeColor(out, "dark")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(themeColor(out, "light")).not.toBe(themeColor(out, "dark"));
  });

  it("reads the academy's own background token", () => {
    const branded = computeTheme({ ...EMPTY_TENANT_THEME, primary: "#1d4ed8" }, null, defs);
    for (const mode of ["light", "dark"] as const)
      expect(themeColor(branded, mode)).toBe(toHex(toOklch(branded[mode].background)));
  });

  it("applyThemeColor rewrites every theme-color meta", () => {
    const metas = [new Map<string, string>(), new Map<string, string>()];
    const doc = {
      querySelectorAll: () =>
        metas.map((m) => ({ setAttribute: (k: string, v: string) => m.set(k, v) })),
    } as unknown as Pick<Document, "querySelectorAll">;
    applyThemeColor(doc, "#123456");
    expect(metas.map((m) => m.get("content"))).toEqual(["#123456", "#123456"]);
  });
});
