/*
 * The sheet for the visitor's display settings, more contrast and forced colours (ACA-1044;
 * styles/v3/prefs, built into public/v3/generated/prefs.css). Every layout links it after the
 * site's sheet with `media` set to those two settings, so a visitor who uses neither never waits
 * for it (the browser fetches it late and does not block the page) and the site's sheet keeps its
 * budget. Bump `v` when the sheet changes.
 */
export const PREFS_SHEET = "/v3/generated/prefs.css?v=1";
export const PREFS_MEDIA = "(prefers-contrast: more), (forced-colors: active)";

export function PrefsSheet() {
  return <link href={PREFS_SHEET} media={PREFS_MEDIA} precedence="default" rel="stylesheet" />;
}
