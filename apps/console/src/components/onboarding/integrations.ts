import type { ColourPresetId } from "@academorix/domain";

/*
 * Contracts this feature consumes from specs built in parallel (merge order 042 → 049 → 043 →
 * 044 → 045). Each is the smallest stand-in under the name the owning spec's design uses, kept
 * inside onboarding so the merge step swaps one file. Grep `INTEGRATION(` to find them all.
 */

// INTEGRATION(049): user-scope settings keys (`appearance.locale`, `appearance.digits`,
// `appearance.preset`, `appearance.mode`) through `PUT /settings/values { scope: "user" }`
// (`useSaveSetting()` in @academorix/api/react). Until then the console keeps them on this
// browser, where its i18n / theme providers already read them.
const USER_PREFS_KEY = "academorix.console.userSettings";
export type UserSettingKey =
  | "appearance.locale"
  | "appearance.digits"
  | "appearance.mode"
  | "appearance.preset";

export function saveUserSettings(values: Partial<Record<UserSettingKey, string>>): Promise<void> {
  try {
    const prev = JSON.parse(window.localStorage.getItem(USER_PREFS_KEY) ?? "{}") as Record<
      string,
      string
    >;
    window.localStorage.setItem(USER_PREFS_KEY, JSON.stringify({ ...prev, ...values }));
  } catch {
    /* storage blocked: the step's answers on the run still record the choice */
  }
  return Promise.resolve();
}

// INTEGRATION(043): the per-user colour preset (`PATCH /identity/me/appearance`, then 049's
// `appearance.preset`) and its renderer (`@academorix/theming/web` applies the token file). The
// stub records the choice; the console's colours change once 043's renderer is mounted.
export const PRESET_STORAGE_KEY = "academorix.console.preset";
export function applyColourPreset(preset: ColourPresetId): void {
  try {
    window.localStorage.setItem(PRESET_STORAGE_KEY, preset);
  } catch {
    /* noop */
  }
  document.documentElement.dataset.preset = preset;
}
export function storedColourPreset(): ColourPresetId | null {
  try {
    return (window.localStorage.getItem(PRESET_STORAGE_KEY) as ColourPresetId | null) ?? null;
  } catch {
    return null;
  }
}

// INTEGRATION(043): the academy theme write (`PATCH /tenancy/theme` → 049 `branding.theme`). Until
// then the branding step saves the brand colour to the profile settings page, where the
// console's Academy profile page reads it today.
export const BRANDING_SETTINGS_KEY = "tenant:profile";

// Spec 044's enrolment screens live on `/me/security` (passkeys, two-step verification, backup
// codes); the security step opens them.
// INTEGRATION(044): the member's factor status and requirement (Factor Gate:
// `GET /identity/me/security` → `factorRequirement()`). Until that read is wired here the step
// assumes "recommended"; "I'll do it later" still records the settings reminder.
export interface SecurityStatus {
  requirement: "none" | "recommended" | "required";
  /** When `required`: the grace period's end (ISO). */
  graceEndsAt: string | null;
  passkeys: number;
  totp: boolean;
}
export const SECURITY_ENROLMENT_READY = true;
export const SECURITY_ROUTES = {
  passkey: "/me/security",
  twoFactor: "/me/security",
} as const;
export function useSecurityStatus(): { data: SecurityStatus; isLoading: false } {
  return {
    data: { requirement: "recommended", graceEndsAt: null, passkeys: 0, totp: false },
    isLoading: false,
  };
}
