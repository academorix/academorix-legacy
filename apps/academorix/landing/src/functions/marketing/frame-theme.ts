/*
 * The theme a product shot is drawn in, and the theme of the frame around it (ACA-2939, owner
 * 30 Nov: "also in all page mockups"). Follow the page is the default:
 *
 * - A live shot (real HTML, `components/land/kit/live-shot.tsx`) follows the page's theme, and so
 *   does its frame: a light screen on a light page, a dark screen on a dark page (DH-0084), from the
 *   same markup, no second picture set.
 * - A pin (`theme` on the shot in the content files) is kept only with a written reason beside it,
 *   such as a printed page; the content guard (scripts/landing-theme-follow.test.mjs) holds that.
 * - A raster picture cannot change, so its frame keeps the picture's own theme (`SHOT_THEMES`,
 *   measured from the file by scripts/land-shot-themes.mjs).
 * - A screen captured on a dark band stays dark (the generator writes `theme: "dark"`); a capture
 *   from a light board names no theme of its own, it only shows where the canvas drew it.
 *
 * Pure, no imports, so the node tests run it as it is.
 */

export type ShotTheme = "light" | "dark";

/** The frame's theme: the pin, else nothing for a live screen (the page decides), else the picture's. */
export function frameTheme(
  pin: ShotTheme | undefined,
  live: boolean,
  pictured: ShotTheme | undefined,
): ShotTheme | undefined {
  if (pin) return pin;
  return live ? undefined : pictured;
}

/** A live screen's own theme: the pin, else a capture from a dark band stays dark, else the page's. */
export function liveScreenTheme(
  pin: ShotTheme | undefined,
  captured: ShotTheme | undefined,
): ShotTheme | undefined {
  return pin ?? (captured === "dark" ? "dark" : undefined);
}
