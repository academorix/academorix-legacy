import type { MemberConfig } from "./config";
import type { TenantThemeInputWire, UserAppearanceWire } from "./theming";

/*
 * The runtime half of the theming contract part (spec 043): the Member Config selectors. `theming.ts`
 * is generated (from tools/scripts/data/contract-parts/theming.json) and re-exports this file, so
 * every name is still imported from "./theming".
 */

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
