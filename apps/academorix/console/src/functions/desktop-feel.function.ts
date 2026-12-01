import {
  desktopPlatform,
  invokeShell,
  isDesktop,
  tauriGlobal,
} from "@/functions/desktop-env.function";

import {
  allowsSystemMenu,
  blocksDrag,
  isPinchZoom,
  mouseHistoryDirection,
  type FeelTarget,
} from "./desktop-feel-model.function";

/*
 * Desktop shell feel (apps/academorix/help/src/internal/standards/ui.md, "Desktop shell feel"): inside the desktop app the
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

/** Call once, before the first render. */
export function installDesktopFeel(): void {
  if (!isDesktop()) return;
  const root = document.documentElement;
  root.dataset.desktop = desktopPlatform();

  // macOS overlay title bar: the shell says when it is on; the CSS leaves room for the window
  // buttons (`html[data-titlebar]`), except in native full screen, where they are hidden.
  if ((globalThis as { __ACADEMORIX_TITLEBAR__?: string }).__ACADEMORIX_TITLEBAR__ === "overlay") {
    root.dataset.titlebar = "overlay";
    void tauriGlobal()?.event.listen("desktop:fullscreen", (e) => {
      if ((e.payload as unknown) === true) root.dataset.fullscreen = "";
      else delete root.dataset.fullscreen;
    });
  }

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

  // The mouse's side buttons go back and forward, as in a browser (a drawer is a route, so Back
  // closes it before it leaves the list).
  window.addEventListener("mouseup", (e) => {
    const dir = mouseHistoryDirection(e.button);
    if (!dir) return;
    e.preventDefault();
    if (dir === "back") window.history.back();
    else window.history.forward();
  });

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
    void invokeShell("desktop_set_theme", { dark: now });
  };
  new MutationObserver(report).observe(root, {
    attributes: true,
    attributeFilter: ["class", "data-theme"],
  });
  report();
}
