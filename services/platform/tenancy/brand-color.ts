import { parseColor, toHex } from "@academorix/theming";

/**
 * #18: the academy's brand colour has one source — the theme's `primary` (spec 043, written by
 * onboarding and Settings → Branding). The `brand_color` column is the sign-up default and a
 * mirror kept for older readers; every wire answers this, as `#RRGGBB` (emails need hex).
 */
export function brandColorOf(t: { brandColor: string; theme?: unknown }): string {
  const primary = (t.theme as { primary?: unknown } | null | undefined)?.primary;
  const c = typeof primary === "string" ? parseColor(primary) : null;
  return c ? toHex({ ...c, alpha: 1 }).toUpperCase() : t.brandColor;
}
