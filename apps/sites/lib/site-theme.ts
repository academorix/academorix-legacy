import { defaultTypePairing, type PublicSiteDocument } from "@academorix/domain";
import type { CSSProperties } from "react";

import { brandColors, darkFill } from "./color";
import { safeColor } from "./site-url";
import { radiusStep } from "./v2-view";

/*
 * How an academy's brand becomes the site's look (canvas SiteTheme; public/v3/site.css part 1).
 * The colours are the academy's brand colour and the readable shades lib/color.ts derives from it
 * (AA-checked), set as the kit's `--tenant-*` variables on <html>; nothing else of the theme can be
 * replaced. The preset and the light / dark choice are classes on <html>:
 *
 *   mode "system" → `st-auto` (dark follows the visitor's setting, through a media query)
 *   mode "dark"   → `dark`;   the Night preset is always dark (`dark st-night`)
 *   preset Clean  → `st-clean` (upright titles, softer corners); Bold is the default face
 *   theme radius  → `st-r-<step>` on <body>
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
  const derived = brandColors(brand);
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
