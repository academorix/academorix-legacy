/*
 * Spec 043 — the academy theme (tenancy) and the member's appearance (identity).
 *
 * INTEGRATION(042): until `GET /me/config` lands, the apps read these two directly; 042's
 * `MemberConfig.academy.theme` and `.appearance` carry the same shapes (`TenantThemeInputWire`,
 * `UserAppearanceWire`), and the hooks in `react/theming.ts` switch to `useMyConfig()`.
 * INTEGRATION(049): both become settings keys (`branding.theme`, `appearance.*`); the shapes
 * stay.
 */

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
