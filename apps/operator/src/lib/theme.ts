/*
 * Light / dark for Ops. Night (dark) is the default, as on every Academorix surface; the choice
 * is kept on this browser only (`index.html` applies it before first paint). The colours
 * themselves come from the brand tokens — this only flips the `dark` / `light` class.
 */
import { createWebSafeStore } from "@academorix/logic/react";

export type Theme = "light" | "dark";
export const THEME_KEY = "academorix.ops.theme";

const store = createWebSafeStore("local");

export const parseTheme = (value: string | null | undefined): Theme =>
  value === "light" ? "light" : "dark";

export const otherTheme = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");

/** The theme currently applied to the page. */
export function currentTheme(): Theme {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

/** Applies and remembers a theme; storage may be blocked, then it lasts for this tab. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  root.style.colorScheme = theme;
  // Blocked storage: the choice lasts for this tab.
  store.setString(THEME_KEY, theme);
}
