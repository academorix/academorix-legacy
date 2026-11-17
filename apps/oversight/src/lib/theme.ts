/*
 * Light / dark. Officials' screens open dark, the public register and the portal open light
 * (design canvas); the choice is kept on this browser only (`index.html` applies it before first
 * paint). The colours come from the brand tokens and the authority's brand (lib/brand.ts).
 */

export type Mode = "light" | "dark";
export const THEME_KEY = "academorix.oversight.theme";

export const otherMode = (mode: Mode): Mode => (mode === "dark" ? "light" : "dark");

/** The mode currently applied to the page. */
export function currentMode(): Mode {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

/** The mode the person chose on this browser, if any. */
export function savedMode(): Mode | null {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

export function rememberMode(mode: Mode): void {
  try {
    window.localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* blocked storage: the choice lasts for this tab */
  }
}
