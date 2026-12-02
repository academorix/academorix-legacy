import { lazy, Suspense } from "react";

import { isDesktop } from "@/functions/desktop-env.function";
import { electronShell } from "@/functions/electron-shell";

/*
 * The desktop app's menu wiring (`desktop-menu.tsx`) is loaded only inside the app, so the web
 * console's first load does not carry it. In a browser both components render nothing, and the
 * web build (`__DESKTOP__` false) does not carry the menu at all.
 */
const Bridge = __DESKTOP__
  ? lazy(() => import("./desktop-menu").then((m) => ({ default: m.DesktopBridge })))
  : null;
const Sync = __DESKTOP__
  ? lazy(() => import("./desktop-menu").then((m) => ({ default: m.DesktopMenuSync })))
  : null;
/** The Electron app's launcher (K2, ACA-1201): the shortcut's palette and the menu bar's today. */
const Launcher = __DESKTOP__ ? lazy(() => import("./electron-launcher")) : null;

/** Root level, inside the session: labels, the signed-out menu, links and updates. */
export function DesktopBridge() {
  if (!Bridge || !isDesktop()) return null;
  return (
    <Suspense fallback={null}>
      <Bridge />
    </Suspense>
  );
}

/**
 * In the console shell: the signed-in menu, badge, notifications and their clicks (`actions` by
 * menu id) in both desktop shells; in the Electron app the launcher as well.
 */
export function DesktopMenuSync({ actions }: { actions: Readonly<Record<string, () => void>> }) {
  if (__DESKTOP__ && Launcher && electronShell()) {
    return (
      <Suspense fallback={null}>
        <Launcher />
        {Sync ? <Sync actions={actions} /> : null}
      </Suspense>
    );
  }
  if (!Sync || !isDesktop()) return null;
  return (
    <Suspense fallback={null}>
      <Sync actions={actions} />
    </Suspense>
  );
}
