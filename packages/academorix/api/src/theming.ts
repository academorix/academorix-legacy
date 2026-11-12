/*
 * Spec 043 — the academy theme (tenancy) and the member's appearance (identity).
 *
 * `GET /me/config` carries the member's appearance (`MemberConfig.appearance`, the same
 * `UserAppearanceWire`); the endpoints below remain the read / write path for each.
 * The appearance is stored as the user-scope settings keys `appearance.mode | .preset |
 * .textSize` behind the same endpoints. The academy theme is stored as the tenant-scope settings
 * key `branding.theme` (tenancy `theme-store.ts`); `GET/PATCH /tenancy/theme` are its read and write path.
 */

import type { MemberConfig } from "./config";

/** The academy's branding choices (`@academorix/theming` TenantThemeInput, wire-widened). */
export interface TenantThemeInputWire {
  logo: { light: string | null; dark: string | null };
  /** Browser-tab icon (`fil_…` or https); missing/null = the product icon. */
  favicon?: string | null;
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
  /**
   * `GET /tenancy/theme/draft` — the brand staged in the Website editor (sites-builder §7.2),
   * behind `sites.builder`. The website's editors and the brand's editors may read it.
   */
  themeDraft(): Promise<ThemeDraftView>;
  /**
   * `PATCH /tenancy/theme/draft` — stage a brand for the website's next Publish. Brand editors
   * (`settings.tenant.edit` + `academyBranding`); a `baseVersion` the Branding page has moved
   * past answers `aborted`. Audited "Branding (staged)".
   */
  stageThemeDraft(input: {
    idempotencyKey: string;
    theme: TenantThemeInputWire;
    baseVersion: number;
  }): Promise<ThemeDraftView>;
  /** `DELETE /tenancy/theme/draft` — discard the staged brand. */
  discardThemeDraft(input: { idempotencyKey: string }): Promise<ThemeDraftView>;
}

/** The Website editor's staged brand (`/tenancy/theme/draft`). */
export interface ThemeDraftView {
  /** The staged theme; null = nothing staged (the published brand applies). */
  draft: TenantThemeInputWire | null;
  /** The published brand's version: sent back with the next stage. */
  baseVersion: number;
  /** This person may change the brand (`settings.tenant.edit` + `academyBranding`). */
  canEdit: boolean;
  /** The Branding page saved after this draft was staged: Publish would refuse it. */
  stale: boolean;
}

// ── Member Config selectors (spec 042) ────────────────────────────────────────────────────────

// Selectors run in render and feed effects keyed on their result: they must return the SAME object
// for the same Member Config, or `ThemeSync` re-feeds the theme runtime on every render, which
// re-renders it, which re-feeds it (React #185 once the academy has a saved theme).
const themeCache = new WeakMap<
  MemberConfig,
  { tenantId: string; theme: TenantThemeInputWire | null }
>();
const appearanceCache = new WeakMap<MemberConfig, { appearance: UserAppearanceWire | null }>();

/** Select the academy's theme from a Member Config for painting (spec 042). */
export function selectAcademyTheme(
  m: MemberConfig | undefined,
): { tenantId: string; theme: TenantThemeInputWire | null } | undefined {
  if (!m || !m.academy) return undefined;
  let r = themeCache.get(m);
  if (!r) themeCache.set(m, (r = { tenantId: m.academy.id, theme: m.academy.theme }));
  return r;
}

/**
 * The Member Config with the academy's saved theme written in (a new object, so the selector
 * above answers a new theme and `ThemeSync` repaints). Used after a theme save: nothing refetches
 * Member Config, so without this the shell keeps the old brand until a reload.
 */
export function withAcademyTheme(
  m: MemberConfig | undefined,
  theme: TenantThemeInputWire | null,
): MemberConfig | undefined {
  return m?.academy ? { ...m, academy: { ...m.academy, theme } } : m;
}

/** Select the member's appearance from a Member Config for painting (spec 042). */
export function selectAppearance(
  m: MemberConfig | undefined,
): { appearance: UserAppearanceWire | null } | undefined {
  if (!m) return undefined;
  let r = appearanceCache.get(m);
  if (!r) appearanceCache.set(m, (r = { appearance: m.appearance }));
  return r;
}
