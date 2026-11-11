import { desktopPlatform, isDesktop } from "@/lib/desktop";

import { allowsSystemMenu, blocksDrag, isPinchZoom, type FeelTarget } from "./desktop-feel-model";

/*
 * Desktop shell feel (docs/standards/ui.md, "Desktop shell feel"): inside the desktop app the
 * console behaves like an app, not a web page. Everything here is scoped to the app: it marks
 * `<html data-desktop="mac|windows|linux">` (the CSS in styles.css hangs off that attribute)
 * and does nothing at all in a browser.
 */

const target = (e: Event): FeelTarget | null => {
  const el = e.target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return null;
  return {
    tagName: el.tagName,
    type: (el as HTMLInputElement).type,
    isContentEditable: el.isContentEditable,
    draggable: el.closest?.('[draggable="true"]') !== null,
  };
};

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
const invoke = (): Invoke | undefined =>
  (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

/** Call once, before the first render. */
export function installDesktopFeel(): void {
  if (!isDesktop()) return;
  const root = document.documentElement;
  root.dataset.desktop = desktopPlatform();

  // No pinch-zoom of the page (the View menu's zoom keeps working).
  window.addEventListener(
    "wheel",
    (e) => {
      if (isPinchZoom(e)) e.preventDefault();
    },
    { passive: false },
  );
  for (const gesture of ["gesturestart", "gesturechange"])
    window.addEventListener(gesture, (e) => e.preventDefault());

  // The browser's context menu only where the system's Cut / Copy / Paste belongs. The page's
  // own ContextMenu handles its event first and is not affected. Development keeps Inspect.
  if (!import.meta.env.DEV)
    window.addEventListener("contextmenu", (e) => {
      const el = target(e);
      const selected = (window.getSelection()?.toString() ?? "").length > 0;
      if (!el || !allowsSystemMenu(el, selected)) e.preventDefault();
    });

  window.addEventListener("dragstart", (e) => {
    const el = target(e);
    if (el && blocksDrag(el)) e.preventDefault();
  });

  // The window's own background follows the theme, so the next launch (and a resize) never
  // flashes the other colour before the page paints.
  let dark: boolean | null = null;
  const report = () => {
    const now = root.classList.contains("dark");
    if (now === dark) return;
    dark = now;
    void invoke()?.("desktop_set_theme", { dark: now })?.catch(() => undefined);
  };
  new MutationObserver(report).observe(root, {
    attributes: true,
    attributeFilter: ["class", "data-theme"],
  });
  report();
}
