import {
  defaultTypePairing,
  visitorThemeSwitchOn,
  type PublicSiteDocument,
} from "@academorix/domain";
import type { CSSProperties } from "react";

import { darkFill, v3Colors } from "./color.function";
import { safeColor } from "./site-url.function";
import { radiusStep } from "./v2-view.function";

/*
 * How an academy's brand becomes the site's look (canvas SiteTheme; public/v3/site.css part 1).
 * The colours are the academy's brand colour and the readable shades src/functions/color.function.ts derives from it
 * (AA-checked), set as the kit's `--tenant-*` variables on <html>; nothing else of the theme can be
 * replaced. The preset and the light / dark choice are classes on <html>:
 *
 *   mode "system" → `st-auto` (dark follows the visitor's setting, through a media query)
 *   mode "dark"   → `dark`;   the Night preset is always dark (`dark st-night`)
 *   preset Clean  → `st-clean` (upright titles, softer picture corners); Bold is the default face
 *   theme radius  → `st-r-<step>` on <body>; shapes picture areas only (`--st-radius-media`).
 *                   Controls 4 px, surfaces 6 px and chips as pills keep their role on every
 *                   academy (lead ruling SITE-T17: an academy never chooses those corners)
 *   type pairing  → `st-t-<pairing>` (sport, clean, plain, modern; canvas EditorTypeInvoice): the
 *                   heading face, the preset's own when none is chosen; Arabic and Russian keep
 *                   their faces whatever is chosen (their `[lang]` rules sit on <body>)
 *
 * No second brand colour exists in the academy's branding yet: `--tenant-second` falls back to the
 * brand colour (backend gap, listed in the hand-over).
 */
export interface SiteTheme {
  htmlClass: string;
  bodyClass: string;
  style: CSSProperties | undefined;
  /** The academy's brand colour (theme-color), or null. */
  brand: string | null;
}

export function siteTheme(o: {
  primary: string | null | undefined;
  brandColor: string | null | undefined;
  radius: unknown;
  design: PublicSiteDocument["design"] | null;
}): SiteTheme {
  const brand = safeColor(o.primary) ?? safeColor(o.brandColor);
  const derived = v3Colors(brand);
  const fill = darkFill(brand);
  const style = brand
    ? ({
        "--tenant-accent": brand,
        ...(derived
          ? {
              "--tenant-accent-foreground": derived.onBrand,
              "--tenant-link": derived.linkLight,
              "--tenant-link-dark": derived.accentDark,
            }
          : {}),
        ...(fill ? { "--tenant-fill-dark": fill } : {}),
      } as CSSProperties)
    : undefined;
  const preset = o.design?.preset ?? "bold";
  const mode = o.design?.mode ?? "system";
  const html = ["ax"];
  if (preset === "night") html.push("dark", "st-night");
  else if (mode === "dark") html.push("dark");
  else if (mode === "system") html.push("st-auto");
  if (preset === "clean") html.push("st-clean");
  html.push(`st-t-${o.design?.type ?? defaultTypePairing(preset)}`);
  const step = radiusStep(o.radius);
  const body = ["st-site", "st-page", step ? `st-r-${step}` : null].filter(Boolean).join(" ");
  return { htmlClass: html.join(" "), bodyClass: body, style, brand };
}

/*
 * The visitor's light / dark control (canvas SiteThemeSwitch). It shows only while the academy's
 * mode follows the visitor (`system`) and the academy has not turned it off
 * (`design.visitorThemeSwitch`, default on); a fixed Light or Dark mode, and the Night preset, which
 * is always dark, have no control and ignore a stored choice. The choice lives in the visitor's own
 * browser only (localStorage, never a cookie, nothing sent); a tiny script in the head applies it
 * before the first paint so a page never flashes the other theme.
 */
export function themeSwitchOn(design: PublicSiteDocument["design"] | null): boolean {
  if (!design) return false;
  return (
    (design.mode ?? "system") === "system" &&
    design.preset !== "night" &&
    visitorThemeSwitchOn(design)
  );
}

/** The localStorage key of the visitor's choice (`light` or `dark`; absent = follow the device). */
export const THEME_KEY = "st-theme";

/**
 * The script that applies the stored choice to <html> before paint. It acts only on a page that
 * says its control is on (`data-theme-switch="on"`), so a fixed-mode site never reads it.
 */
export const THEME_SCRIPT = `(function(){try{var d=document.documentElement;if(d.getAttribute("data-theme-switch")!=="on")return;var v=localStorage.getItem("${THEME_KEY}");if(v==="light"||v==="dark"){d.classList.remove("st-auto","dark");if(v==="dark")d.classList.add("dark")}}catch(e){}})();`;
