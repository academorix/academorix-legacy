import { lazy, Suspense } from "react";

import { isDesktop } from "@/functions/desktop-env.function";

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

/** Root level, inside the session: labels, the signed-out menu, links and updates. */
export function DesktopBridge() {
  if (!Bridge || !isDesktop()) return null;
  return (
    <Suspense fallback={null}>
      <Bridge />
    </Suspense>
  );
}

/** In the console shell: the signed-in menu and its clicks. `actions` by menu id. */
export function DesktopMenuSync({ actions }: { actions: Readonly<Record<string, () => void>> }) {
  if (!Sync || !isDesktop()) return null;
  return (
    <Suspense fallback={null}>
      <Sync actions={actions} />
    </Suspense>
  );
}
