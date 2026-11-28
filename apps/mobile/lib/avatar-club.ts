import type { AvatarClubTheme } from "@academorix/brand/avatars";
import { deriveAccent, parseColor, readTenantTheme, toHex, type Oklch } from "@academorix/theming";

/*
 * The `club` kit colourway (ACA-1481): an athlete's kit in the academy's own primary and accent.
 * Both come from the tenant theme the app already loads (the Member Config's academy theme, the
 * same input `ThemeRuntime` paints with) and the academy setting below; nothing here is ever sent.
 * The drawing (`colourwayColours` in @academorix/brand) still falls back to the home kit when the
 * colours are missing, the setting is off or the contrast is below 3:1.
 */

/** The academy setting (config, tenant scope, default on). */
export const KITS_IN_OUR_COLOURS = "avatars.kitsInOurColours";

/** The setting's value: on unless the academy turned it off (missing or unreadable = on). */
export const kitsInOurColours = (value: unknown): boolean => value !== false;

const hex = (c: Oklch): string => toHex({ ...c, alpha: 1 });

/**
 * The club colours for the drawing from the academy's stored theme (`academy.theme`, any shape:
 * it is read with `readTenantTheme`). No primary = no theme (null: the home kit). An accent left
 * unset is the one the theme derives from the primary, as everywhere else in the app.
 */
export function avatarClubTheme(rawTheme: unknown, enabled: boolean): AvatarClubTheme | null {
  const input = readTenantTheme(rawTheme);
  const primary = input?.primary ? parseColor(input.primary) : null;
  if (!primary) return null;
  const accent = (input?.accent ? parseColor(input.accent) : null) ?? deriveAccent(primary);
  return { primary: hex(primary), accent: hex(accent), enabled };
}
