/*
 * The Ops page preview (Ops > Website > a page) frames this site with `?theme=light|dark` so an
 * operator can see a page in both themes. The site's own theme comes from next-themes (light by
 * default, the visitor's choice kept in this browser), which never read that parameter, so the dark
 * preview showed light. The parameter is honoured ONLY when the page is framed: a visitor who types
 * it into the address bar of their own tab changes nothing. The theme is FORCED (next-themes
 * `forcedTheme`, src/app/preview-theme.tsx), never saved: the frame's storage keeps whatever it had.
 */
export type PreviewTheme = "light" | "dark";

/** The theme an Ops preview asks for, else null (not framed, no parameter, or any other word). */
export function previewThemeFromSearch(search: string, framed: boolean): PreviewTheme | null {
  if (!framed) return null;
  const value = new URLSearchParams(search).get("theme");
  return value === "light" || value === "dark" ? value : null;
}
