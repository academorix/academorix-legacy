/**
 * The help centre's colour themes (ACA-2350). It opens light, like the site (apps/academorix/landing
 * `providers.tsx`); Dark and System stay one press away in the sidebar foot and are remembered on the
 * device (next-themes' `theme` key, the one the layout's provider reads). The Enterprise and Oversight
 * pages are dark by rule (ACA-2328); the help centre is not one of them.
 */
export const THEMES = ["light", "dark", "system"] as const;

export type ThemeChoice = (typeof THEMES)[number];

export const DEFAULT_THEME: ThemeChoice = "light";

/** The device key next-themes keeps the choice under (its default `storageKey`). */
export const THEME_STORAGE_KEY = "theme";

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return (THEMES as readonly unknown[]).includes(value);
}
