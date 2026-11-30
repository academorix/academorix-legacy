import { DEFAULT_APPEARANCE, previewTheme } from "@academorix/theming";
import {
  applyTheme,
  applyThemeColor,
  themeColor,
  type RootLike,
  type ThemeStorage,
} from "@academorix/theming/web";

import { authHost } from "../worker/hosts";

import { THEME_DEFS } from "./theme-defs.function";

/** Fired after the brand reset so the theme provider drops the academy it still holds. */
export const BRAND_RESET_EVENT = "academorix:brand-reset";

type ResetRoot = RootLike & {
  removeAttribute?(name: string): void;
  classList: RootLike["classList"] & { contains?(c: string): boolean };
};

/**
 * Forget the academy's brand when its session ends (sign-out, expiry). The stored themes and the
 * active pointer go (the pre-paint script then paints nothing next load); the live document
 * returns to the Academorix baseline: academy variables and hash removed, baseline applied in the
 * member's current mode. The light / dark preference (`academorix.console.theme`) is not touched.
 */
export function resetAcademyBrand(
  storage: Pick<ThemeStorage, "clearAll">,
  root: ResetRoot,
  doc?: Pick<Document, "querySelectorAll">,
  mode?: "light" | "dark",
): void {
  storage.clearAll();
  const m = mode ?? (root.classList.contains?.("light") ? "light" : "dark");
  const baseline = previewTheme(null, { ...DEFAULT_APPEARANCE, mode: m }, THEME_DEFS);
  applyTheme(root, baseline, { mode: m, animate: false, reducedMotion: true });
  root.removeAttribute?.("data-theme-hash");
  if (doc) applyThemeColor(doc, themeColor(baseline, m));
}

/**
 * The sign-in host (`auth.<apex>`) has a localStorage of its own that a sign-out on `console.` or a
 * workspace host never reaches: nothing academy-specific is ever stored there.
 */
export function onAuthHost(host: string, apex: string): boolean {
  return !!apex && host.toLowerCase() === authHost(apex);
}

/**
 * May the runtime write the pre-paint record and the active pointer? Not for an unsaved preview,
 * not on the sign-in host, and not when this tab wrote the pointer and it has since been cleared
 * (a sign-out in another tab must not be undone by this one).
 */
export function mayStoreBrand(s: {
  tenantId: string | null;
  preview: boolean;
  host: string;
  apex: string;
  ownsPointer: boolean;
  active: string | null;
}): boolean {
  if (!s.tenantId || s.preview || onAuthHost(s.host, s.apex)) return false;
  return !(s.ownsPointer && s.active === null);
}
