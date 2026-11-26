import type { AcademyBranding } from "@academorix/api";
import { readTenantTheme, type TenantThemeInput } from "@academorix/theming";

/*
 * ACA-2145: the theme input the console paints for the active academy.
 *
 * The public pages (invite, sign-in) wear the academy's colour from its branding: the server
 * answers the saved theme's primary, else the academy's brand colour (tenancy `brandColorOf`).
 * The signed-in console read the saved theme alone, so an academy that never saved one (or saved
 * a logo without a colour) turned Academorix lime the moment its invitee signed in, and "Academy
 * colours" showed lime. Here the saved theme still wins field by field; only what it leaves empty
 * is filled from the same branding the public pages show, so every page agrees.
 */

const HEX = /^#[0-9a-f]{6}$/i;

export function academyThemeInput(
  theme: unknown,
  branding: Pick<AcademyBranding, "logo" | "theme"> | null | undefined,
): TenantThemeInput | null {
  const saved = readTenantTheme(theme);
  const color = branding?.theme?.brandColor ?? null;
  const primary = color && HEX.test(color) ? color : null;
  const logo = { light: branding?.logo.light ?? null, dark: branding?.logo.dark ?? null };
  if (!saved) {
    if (!primary && !logo.light && !logo.dark) return null;
    return readTenantTheme({ primary, logo });
  }
  const savedLogo = saved.logo.light || saved.logo.dark;
  return {
    ...saved,
    primary: saved.primary ?? primary,
    logo: savedLogo ? saved.logo : logo,
  };
}
