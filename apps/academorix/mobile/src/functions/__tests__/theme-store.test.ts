import { EMPTY_TENANT_THEME, TEXT_SCALE } from "@academorix/theming";
import { NATIVE_TEXT_SIZES, toNativeVariables } from "@academorix/theming/native";
import { describe, expect, it } from "vitest";

import {
  computeMobileTheme,
  DEFAULT_MOBILE_APPEARANCE,
  LEGACY_MODE_KEY,
  readStoredAppearance,
  readStoredTenantTheme,
  writeStoredAppearance,
  writeStoredTenantTheme,
  type SyncKV,
} from "../theme-store.function";

const memory = (): SyncKV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

describe("mobile theme store (spec 043, 6.2 / 8.7)", () => {
  it("defaults to Night; reads the pre-043 mode key", () => {
    const kv = memory();
    expect(readStoredAppearance(kv)).toEqual({
      appearance: DEFAULT_MOBILE_APPEARANCE,
      explicit: false,
    });
    kv.setItem(LEGACY_MODE_KEY, "light");
    expect(readStoredAppearance(kv).appearance.mode).toBe("light");
  });

  it("round-trips the appearance and the active academy's theme", () => {
    const kv = memory();
    writeStoredAppearance(kv, { mode: "system", preset: "mint", textSize: "lg" });
    expect(readStoredAppearance(kv)).toEqual({
      appearance: { mode: "system", preset: "mint", textSize: "lg" },
      explicit: true,
    });
    const input = { ...EMPTY_TENANT_THEME, primary: "#1d4ed8", radius: "lg" as const };
    writeStoredTenantTheme(kv, "ten_abc", input);
    expect(readStoredTenantTheme(kv)).toEqual({ tenantId: "ten_abc", input });
  });

  it("the academy's default mode applies until the member chooses; the lock always wins (8.8)", () => {
    const input = { ...EMPTY_TENANT_THEME, primary: "#1d4ed8", defaultMode: "light" as const };
    expect(computeMobileTheme(input, DEFAULT_MOBILE_APPEARANCE, false).mode).toBe("light");
    expect(
      computeMobileTheme(input, { ...DEFAULT_MOBILE_APPEARANCE, mode: "dark" }, true).mode,
    ).toBe("dark");
    const locked = { ...input, allowUserMode: false };
    expect(
      computeMobileTheme(locked, { ...DEFAULT_MOBILE_APPEARANCE, mode: "dark" }, true).mode,
    ).toBe("light");
  });

  it("native variables carry the text scale and hex colours (6.1, 8.5)", () => {
    const out = computeMobileTheme(
      { ...EMPTY_TENANT_THEME, primary: "#1d4ed8" },
      { mode: "dark", preset: "academy", textSize: "xl" },
      true,
    );
    const vars = toNativeVariables(out, "dark");
    expect(vars["--text-base"]).toBe(NATIVE_TEXT_SIZES.base * TEXT_SCALE.xl);
    expect(vars["--color-accent"]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("computes within the 60 ms device budget (11.1, measured on the host)", () => {
    const t0 = performance.now();
    computeMobileTheme(
      { ...EMPTY_TENANT_THEME, primary: "#7a3fd1" },
      { mode: "system", preset: "coral", textSize: "md" },
      true,
    );
    expect(performance.now() - t0).toBeLessThan(60);
  });
});
