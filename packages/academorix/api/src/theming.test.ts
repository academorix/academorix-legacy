import { describe, expect, it } from "vitest";

import type { MemberConfig } from "./config";
import { selectAcademyTheme, selectAppearance } from "./theming";

/*
 * Spec 042 member config selectors: both are pure functions over MemberConfig.
 */

describe("selectAcademyTheme", () => {
  it("returns undefined for undefined input", () => {
    expect(selectAcademyTheme(undefined)).toBeUndefined();
  });

  it("returns undefined when academy is null", () => {
    const cfg = { academy: null } as unknown as MemberConfig;
    expect(selectAcademyTheme(cfg)).toBeUndefined();
  });

  it("returns the academy theme when present", () => {
    const cfg = {
      academy: {
        id: "ten_123",
        theme: {
          logo: { light: "light.png", dark: "dark.png" },
          primary: "#000000",
          accent: null,
          radius: "md",
          fontId: null,
          defaultMode: "light",
          allowUserMode: true,
        },
      },
    } as unknown as MemberConfig;
    const result = selectAcademyTheme(cfg);
    expect(result).toEqual({
      tenantId: "ten_123",
      theme: {
        logo: { light: "light.png", dark: "dark.png" },
        primary: "#000000",
        accent: null,
        radius: "md",
        fontId: null,
        defaultMode: "light",
        allowUserMode: true,
      },
    });
  });

  it("returns null theme when academy has theme: null", () => {
    const cfg = {
      academy: {
        id: "ten_456",
        theme: null,
      },
    } as unknown as MemberConfig;
    const result = selectAcademyTheme(cfg);
    expect(result).toEqual({ tenantId: "ten_456", theme: null });
  });
});

describe("selectAppearance", () => {
  it("returns undefined for undefined input", () => {
    expect(selectAppearance(undefined)).toBeUndefined();
  });

  it("returns null appearance when not set", () => {
    const cfg = { appearance: null } as unknown as MemberConfig;
    const result = selectAppearance(cfg);
    expect(result).toEqual({ appearance: null });
  });

  it("returns populated appearance", () => {
    const cfg = {
      appearance: {
        mode: "dark",
        preset: "academy",
        textSize: "lg",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    } as unknown as MemberConfig;
    const result = selectAppearance(cfg);
    expect(result).toEqual({
      appearance: {
        mode: "dark",
        preset: "academy",
        textSize: "lg",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    });
  });
});
