import type { SettingKey, TenantThemeInputWire } from "@academorix/api";
import {
  useSaveMyAppearance,
  useSaveSetting,
  useSaveTenantTheme,
  useTenantTheme,
} from "@academorix/api/react";
import type { ColourPresetId } from "@academorix/domain";
import { EMPTY_TENANT_THEME } from "@academorix/theming";

/*
 * Where the journeys' answers are saved. Every write goes to its owner with the step's
 * idempotency key (`ctx.writeKey`), so a retried step replays instead of writing twice:
 *
 *   language, digits   the member's user-scope settings `appearance.locale` / `.digits`
 *                      (spec 049) — the same keys the app and Settings read
 *   mode, preset       the member's Appearance Preference (`PATCH /identity/me/appearance`,
 *                      spec 043); the preview applies through the theme runtime
 *   academy branding   the academy theme (`PATCH /tenancy/theme`, spec 043)
 */

/** Save language / digits to the member's settings (one write per key). */
export function useSaveUserSettings() {
  const { mutateAsync } = useSaveSetting();
  return async (
    values: Partial<Record<"appearance.locale" | "appearance.digits", string>>,
    writeKey: (record: string) => string,
  ): Promise<void> => {
    for (const [key, value] of Object.entries(values))
      await mutateAsync({
        scope: "user",
        key: key as SettingKey,
        value,
        idempotencyKey: writeKey(key),
      });
  };
}

/** Save the member's mode and colour preset (their Appearance Preference). */
export function useSaveAppearanceChoice() {
  const { mutateAsync } = useSaveMyAppearance();
  return (choice: { mode: string; preset: ColourPresetId }, idempotencyKey: string) =>
    mutateAsync({ mode: choice.mode, preset: choice.preset, idempotencyKey });
}

/** Merge a change into the academy theme and save it (owners / admins). */
export function useSaveAcademyTheme() {
  const current = useTenantTheme();
  const { mutateAsync } = useSaveTenantTheme();
  return (
    edit: (current: TenantThemeInputWire) => Partial<TenantThemeInputWire>,
    idempotencyKey: string,
  ) => {
    const base: TenantThemeInputWire = current.data?.theme ?? {
      ...EMPTY_TENANT_THEME,
      logo: { ...EMPTY_TENANT_THEME.logo },
    };
    return mutateAsync({ theme: { ...base, ...edit(base) }, idempotencyKey });
  };
}

/** The brand colour also stays on the academy profile (switchers, emails read it there). */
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
