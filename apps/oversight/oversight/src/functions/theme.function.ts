/*
 * Light / dark / system. Officials' screens open dark, the public register and the portal open light
 * (design canvas); the choice is kept on this browser only (`public/boot.js` applies it before first
 * paint). "System" follows the browser's own colour scheme and moves with it. The colours come from
 * the brand tokens and the authority's brand (lib/brand.ts).
 */

export type Mode = "light" | "dark";
/** What a person can choose: a mode, or to follow the device. */
export type ModeChoice = Mode | "system";
export const MODE_CHOICES: readonly ModeChoice[] = ["light", "dark", "system"];
export const THEME_KEY = "academorix.oversight.theme";

export const isModeChoice = (v: unknown): v is ModeChoice =>
  v === "light" || v === "dark" || v === "system";

/** The mode a choice shows, given what the device prefers. Pure. */
export const resolveChoice = (choice: ModeChoice, systemDark: boolean): Mode =>
  choice === "system" ? (systemDark ? "dark" : "light") : choice;

/** Whether the device prefers dark. Without the answer, dark: it is the officials' default. */
export function systemPrefersDark(): boolean {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
}

/** The mode currently applied to the page. */
export function currentMode(): Mode {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

/** What the person chose on this browser, if anything. */
export function savedChoice(): ModeChoice | null {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return isModeChoice(v) ? v : null;
  } catch {
    return null;
  }
}

export function rememberChoice(choice: ModeChoice): void {
  try {
    window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* blocked storage: the choice lasts for this tab */
  }
}
