import {
  RuntimeApplyError,
  type AppearancePreference,
  type ThemeOutput,
} from "@academorix/theming";
import { applyNativeTheme } from "@academorix/theming/native";
import * as SecureStore from "expo-secure-store";
import { Appearance } from "react-native";
import { Uniwind } from "uniwind";

import { reportError } from "./error-reporting.function";

import {
  computeMobileTheme,
  readStoredAppearance,
  readStoredTenantTheme,
  writeStoredAppearance,
  type SyncKV,
} from "./theme-store.function";

/*
 * The app's theme at launch and on change (spec 043, requirement 6): the stored academy theme
 * and the member's Appearance Preference → a Theme Output from @academorix/theming → Uniwind
 * runtime variables for light and dark + the mode. Night stays the default.
 */

/** The person's mode choice. */
export type Appearance = "system" | "light" | "dark";
export const DEFAULT_APPEARANCE: Appearance = "dark";

/** SecureStore, synchronous reads (the first frame already has the right theme). */
export const secureKV: SyncKV = {
  getItem: (k) => {
    try {
      return SecureStore.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    void SecureStore.setItemAsync(k, v).catch(() => undefined);
  },
};

let current: ThemeOutput | null = null;

/** The output currently applied (the runtime compares hashes). */
export const appliedTheme = () => current;

/** Apply an output; on failure keep the previous theme and report token NAMES only (6.5). */
export function applyAppTheme(output: ThemeOutput): boolean {
  try {
    applyNativeTheme(
      {
        updateCSSVariables: (theme, vars) =>
          Uniwind.updateCSSVariables(theme as "light" | "dark", vars),
        // Only switch when the mode really changes: a redundant setTheme restarts Uniwind's
        // own theme transition (see src/app/_layout.tsx).
        setTheme: (mode) => {
          const now = Uniwind.hasAdaptiveThemes ? "system" : Uniwind.currentTheme;
          if (now !== mode) Uniwind.setTheme(mode as "light" | "dark" | "system");
          // Uniwind Pro's native setTheme leaves React Native's Appearance alone, so the status
          // bar, keyboard, sheets and native headers followed the device, not the app's mode.
          Appearance.setColorScheme(mode === "system" ? "unspecified" : (mode as "light" | "dark"));
        },
      },
      output,
    );
    current = output;
    return true;
  } catch (e) {
    const tokens = e instanceof RuntimeApplyError ? e.tokens : ["unknown"];
    reportError(e, { area: "theme.apply", tokens: tokens.join(",") });
    return false;
  }
}

/** The stored choice's mode (synchronous). */
export function storedAppearance(): Appearance {
  return readStoredAppearance(secureKV).appearance.mode;
}

/** Apply the stored theme — call once at startup, before the first render (6.2). */
export function applyStoredAppearance(): void {
  const { appearance, explicit } = readStoredAppearance(secureKV);
  const { input } = readStoredTenantTheme(secureKV);
  if (!applyAppTheme(computeMobileTheme(input, appearance, explicit)))
    Uniwind.setTheme(appearance.mode);
}

/** Persist an appearance locally (the runtime also saves it to the account). */
export function storeAppearance(a: AppearancePreference): void {
  writeStoredAppearance(secureKV, a);
}
