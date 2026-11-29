/*
 * Light / dark / system for Ops. Night (dark) is the default, as on every Academorix surface; the
 * choice is kept on this browser only (`index.html` applies it before first paint). The colours
 * themselves come from the brand tokens: this only flips the `dark` / `light` class. "System"
 * follows the device's `prefers-color-scheme` and moves with it while the page is open.
 */
import { createWebSafeStore } from "@academorix/logic/react";

/** What is applied to the page. */
export type Theme = "light" | "dark";
/** What the person picked: a fixed theme, or the device's. */
export type ThemeChoice = Theme | "system";
export const THEME_CHOICES: readonly ThemeChoice[] = ["light", "dark", "system"];
export const THEME_KEY = "academorix.ops.theme";

const store = createWebSafeStore("local");

/** The saved word; anything unknown (or nothing saved) is night, the default. */
export const parseThemeChoice = (value: string | null | undefined): ThemeChoice =>
  value === "light" || value === "system" ? value : "dark";

export const parseTheme = (value: string | null | undefined): Theme =>
  value === "light" ? "light" : "dark";

export const otherTheme = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");

/** The theme a choice shows now; `deviceIsLight` is the device's `prefers-color-scheme: light`. */
export const resolveTheme = (choice: ThemeChoice, deviceIsLight: boolean): Theme =>
  choice === "system" ? (deviceIsLight ? "light" : "dark") : choice;

const deviceQuery = () => window.matchMedia("(prefers-color-scheme: light)");

/** The theme currently applied to the page. */
export function currentTheme(): Theme {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

/** The saved choice. */
export const currentThemeChoice = (): ThemeChoice => parseThemeChoice(store.getString(THEME_KEY));

function paint(theme: Theme): void {
  const root = document.documentElement;
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  root.style.colorScheme = theme;
}

/** Applies a theme without remembering it. */
export const applyTheme = paint;

/** Applies and remembers a choice; storage may be blocked, then it lasts for this tab. */
export function applyThemeChoice(choice: ThemeChoice): void {
  paint(resolveTheme(choice, deviceQuery().matches));
  store.setString(THEME_KEY, choice);
}

/**
 * While the saved choice is "system", repaints when the device changes its scheme. Returns the
 * stop function. A fixed choice is never touched by the device.
 */
export function followDeviceTheme(): () => void {
  const query = deviceQuery();
  const onChange = () => {
    if (currentThemeChoice() === "system") paint(resolveTheme("system", query.matches));
  };
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
