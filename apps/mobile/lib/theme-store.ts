import {
  ACADEMORIX_FONT_BASELINE,
  ACADEMORIX_VETTED_FONTS,
} from "@academorix/brand/theme-definitions";
import {
  DEFAULT_APPEARANCE,
  defineFonts,
  definePresets,
  previewTheme,
  readAppearance,
  readTenantTheme,
  VENDORED_PRESETS,
  type AppearancePreference,
  type TenantThemeInput,
  type ThemeDefinitions,
  type ThemeOutput,
} from "@academorix/theming";

/*
 * The mobile app's stored theme inputs (spec 043, 6.2): the member's Appearance Preference and
 * the last active academy's Tenant Theme Input, read synchronously at launch so the first frame
 * is already themed. The inputs are stored (small), not the output: computing takes well under
 * the 60 ms budget (11.1) and keeps the store far below SecureStore's per-value limit.
 *
 * The source is the Member Config (spec 042: `academy.theme`, `appearance`, read by
 * `theme-runtime.tsx`); this store is only its synchronous first-frame copy, rewritten whenever
 * the Member Config answers.
 */

export const THEME_DEFS: ThemeDefinitions = {
  fonts: defineFonts({ baseline: ACADEMORIX_FONT_BASELINE, fonts: ACADEMORIX_VETTED_FONTS }),
  presets: definePresets(VENDORED_PRESETS),
};

/** Pre-043 key: the mode alone ("system" | "light" | "dark"). Still read; still written. */
export const LEGACY_MODE_KEY = "academorix.appearance";
export const APPEARANCE_KEY = "academorix.appearance.v2";
export const ACTIVE_TENANT_KEY = "academorix.theme.active";
export const tenantThemeKey = (tenantId: string) =>
  `academorix.theme.${tenantId.replace(/[^A-Za-z0-9_]/g, "")}`;

export interface SyncKV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Night is the brand default; a member's stored choice wins. */
export const DEFAULT_MOBILE_APPEARANCE: AppearancePreference = {
  ...DEFAULT_APPEARANCE,
  mode: "dark",
};

const parse = (raw: string | null): unknown => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export function readStoredAppearance(kv: SyncKV): {
  appearance: AppearancePreference;
  explicit: boolean;
} {
  const v2 = readAppearance(parse(kv.getItem(APPEARANCE_KEY)));
  if (v2) return { appearance: v2, explicit: true };
  const legacy = kv.getItem(LEGACY_MODE_KEY);
  if (legacy === "light" || legacy === "dark" || legacy === "system")
    return { appearance: { ...DEFAULT_MOBILE_APPEARANCE, mode: legacy }, explicit: true };
  return { appearance: DEFAULT_MOBILE_APPEARANCE, explicit: false };
}

export function writeStoredAppearance(kv: SyncKV, a: AppearancePreference): void {
  kv.setItem(APPEARANCE_KEY, JSON.stringify(a));
  kv.setItem(LEGACY_MODE_KEY, a.mode);
}

export function readStoredTenantTheme(kv: SyncKV): {
  tenantId: string | null;
  input: TenantThemeInput | null;
} {
  const tenantId = kv.getItem(ACTIVE_TENANT_KEY);
  if (!tenantId) return { tenantId: null, input: null };
  return { tenantId, input: readTenantTheme(parse(kv.getItem(tenantThemeKey(tenantId)))) };
}

export function writeStoredTenantTheme(
  kv: SyncKV,
  tenantId: string,
  input: TenantThemeInput | null,
): void {
  kv.setItem(ACTIVE_TENANT_KEY, tenantId);
  kv.setItem(tenantThemeKey(tenantId), JSON.stringify(input));
}

/** The member gets the academy's default mode until they choose one (and always when locked). */
export function computeMobileTheme(
  input: TenantThemeInput | null,
  appearance: AppearancePreference,
  explicit: boolean,
): ThemeOutput {
  const effective = explicit ? appearance : { ...appearance, mode: input?.defaultMode ?? "dark" };
  return previewTheme(input, effective, THEME_DEFS);
}
