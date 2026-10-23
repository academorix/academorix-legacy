import type { AcademyBranding } from "@academorix/api";
import { LOGO_TILE, logoForMode } from "@academorix/theming";

/*
 * "Find my academy" (spec 057 V.32): the academy's web address as a member types it, reduced to
 * its workspace slug for the bootstrap hint. Tenant hosts are one label under the apex
 * (`kouta.academorix.com`, ADR 0014); the platform's own hosts are never a workspace.
 */
const APEX = ".academorix.com";
const PLATFORM_HOSTS = new Set(["app", "auth", "api", "ops", "go", "www", "console"]);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function workspaceSlugOf(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  const query = /[?&]workspace=([^&#]+)/.exec(value);
  if (query) value = query[1] ?? "";
  else {
    value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/[/?#].*$/, "");
    if (value.endsWith(APEX)) value = value.slice(0, -APEX.length);
    else if (value.includes(".")) return null;
  }
  return SLUG.test(value) && !PLATFORM_HOSTS.has(value) ? value : null;
}

const https = (u: string | null) => (u?.startsWith("https://") ? u : null);
const pick = (academy: Pick<AcademyBranding, "logo"> | null, mode: string) =>
  academy
    ? logoForMode(
        { light: https(academy.logo.light), dark: https(academy.logo.dark) },
        mode === "light" ? "light" : "dark", // anything but "light" reads the dark logo
      )
    : { logo: null, tile: null };

/** The academy logo for the colour mode (only an https address): its own, else the other one. */
export const academyLogoFor = (academy: Pick<AcademyBranding, "logo"> | null, mode: string) =>
  pick(academy, mode).logo;

/**
 * #16: the tile a borrowed logo needs (a white logo shown in light mode sits on a dark tile),
 * or null when the logo is the mode's own.
 */
export function academyLogoTile(
  academy: Pick<AcademyBranding, "logo"> | null,
  mode: string,
): string | null {
  const t = pick(academy, mode).tile;
  return t ? LOGO_TILE[t] : null;
}
