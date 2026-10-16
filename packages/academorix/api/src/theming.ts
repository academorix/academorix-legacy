/*
 * Spec 043 — the academy theme (tenancy) and the member's appearance (identity).
 *
 * `GET /me/config` carries the member's appearance (`MemberConfig.appearance`, the same
 * `UserAppearanceWire`); the endpoints below remain the read / write path for each. Both are
 * stored as Setting Values (spec 049): the academy theme is the key `branding.theme`, the
 * member's appearance the user-scope keys `appearance.mode`, `appearance.preset` and
 * `appearance.textSize`; the wire shapes below are unchanged.
 */

import type { MemberConfig } from "./config";

/** The academy's branding choices (`@academorix/theming` TenantThemeInput, wire-widened). */
export interface TenantThemeInputWire {
  logo: { light: string | null; dark: string | null };
  primary: string | null;
  accent: string | null;
  /** none | sm | md | lg | full */
  radius: string;
  fontId: string | null;
  /** light | dark | system */
  defaultMode: string;
  allowUserMode: boolean;
}

export interface TenantThemeView {
  tenantId: string;
  /** null = the Academorix baseline. */
  theme: TenantThemeInputWire | null;
  /** The caller may edit it (owners / admins: `settings.tenant.edit`). */
  canEdit: boolean;
}

/** A member's Appearance Preference. */
export interface UserAppearanceWire {
  /** light | dark | system */
  mode: string;
  /** `academy` or a Colour Preset's Product Name */
  preset: string;
  /** sm | md | lg | xl */
  textSize: string;
  updatedAt: string;
}

export interface ThemingApi {
  /** `GET /tenancy/theme` — any member of the active academy. */
  tenantTheme(): Promise<TenantThemeView>;
  /**
   * `PATCH /tenancy/theme` — owners / admins. `theme: null` resets to the Academorix defaults.
   * A refused theme fails `invalid_argument` with `details.findings[]` ({ code, subject }).
   */
  saveTenantTheme(input: {
    idempotencyKey: string;
    theme: TenantThemeInputWire | null;
  }): Promise<TenantThemeView>;
  /** `GET /identity/me/appearance` — null until the member first saves one. */
  myAppearance(): Promise<{ appearance: UserAppearanceWire | null }>;
  /** `PATCH /identity/me/appearance` — partial; missing fields keep their value. */
  saveMyAppearance(input: {
    idempotencyKey: string;
    mode?: string;
    preset?: string;
    textSize?: string;
  }): Promise<{ appearance: UserAppearanceWire | null }>;
}

// ── Member Config selectors (spec 042) ────────────────────────────────────────────────────────

/** Select the academy's theme from a Member Config for painting (spec 042). */
export function selectAcademyTheme(
  m: MemberConfig | undefined,
): { tenantId: string; theme: TenantThemeInputWire | null } | undefined {
  if (!m || !m.academy) return undefined;
  return { tenantId: m.academy.id, theme: m.academy.theme };
}

/** Select the member's appearance from a Member Config for painting (spec 042). */
export function selectAppearance(
  m: MemberConfig | undefined,
): { appearance: UserAppearanceWire | null } | undefined {
  if (!m) return undefined;
  return { appearance: m.appearance };
}
