/**
 * Brand tokens for email, as hex (email clients don't support `oklch()`).
 * Source: `@academorix/brand/tokens.css` (light theme). `tokens.test.ts` fails when these
 * drift from the brand file — regenerate by converting the new values with `oklchToHex`.
 */
export const color = {
  volt: "#b5ff56",
  volt100: "#ebffd5",
  volt700: "#3a7411",
  volt900: "#1b3f0b",
  amber: "#f8bd40",
  ink: "#080906",
  paper: "#f9fbf5",
  surface: "#ffffff",
  surfaceSecondary: "#eff1eb",
  muted: "#575952",
  border: "#d3d5cf",
  night: "#090b08",
  chalk: "#f5f5f4",
  graphite: "#151711",
  success: "#004b41",
  successSoft: "#daf6ef",
  successSoftForeground: "#00594c",
  warning: "#cc7502",
  warningSoft: "#ffe9d2",
  warningSoftForeground: "#7a3e00",
  danger: "#c51d28",
  dangerSoft: "#ffe4df",
  dangerSoftForeground: "#892a29",
} as const;

/** Which CSS custom property each hex came from (for the drift test). */
export const TOKEN_SOURCE: Record<keyof typeof color, string> = {
  volt: "volt",
  volt100: "volt-100",
  volt700: "volt-700",
  volt900: "volt-900",
  amber: "amber",
  ink: "ink",
  paper: "paper",
  surface: "surface",
  surfaceSecondary: "surface-secondary",
  muted: "muted",
  border: "border",
  night: "night",
  chalk: "chalk",
  graphite: "graphite",
  success: "success",
  successSoft: "success-soft",
  successSoftForeground: "success-soft-foreground",
  warning: "warning",
  warningSoft: "warning-soft",
  warningSoftForeground: "warning-soft-foreground",
  danger: "danger",
  dangerSoft: "danger-soft",
  dangerSoftForeground: "danger-soft-foreground",
};

/**
 * The dark theme of the same brand file, as hex: the grounds and text of an email in the dark
 * scheme (`components/dark-mode.ts`). `night`, `chalk` and `volt` are the same in both themes.
 */
export const dark = {
  surface: "#131411",
  surfaceSecondary: "#1c1d1a",
  surfaceTertiary: "#262724",
  muted: "#abada9",
  border: "#373835",
  accentSoft: "#223409",
  successSoft: "#08362e",
  warningSoft: "#3e290f",
  dangerSoft: "#442321",
} as const;

/** Which dark-theme custom property each `dark` hex came from (for the drift test). */
export const DARK_TOKEN_SOURCE: Record<keyof typeof dark, string> = {
  surface: "surface",
  surfaceSecondary: "surface-secondary",
  surfaceTertiary: "surface-tertiary",
  muted: "muted",
  border: "border",
  accentSoft: "accent-soft",
  successSoft: "success-soft",
  warningSoft: "warning-soft",
  dangerSoft: "danger-soft",
};

export const font = {
  body: '"Barlow", -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  display: '"Barlow Condensed", "Barlow", -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
  arabic: '"Tajawal", "Barlow", "Segoe UI", Tahoma, sans-serif',
} as const;

/** `--radius` is tight (4px) in the brand. */
export const radius = 4;
