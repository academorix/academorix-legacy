import { lazy, Suspense } from "react";

import { isDesktop } from "@/lib/desktop-env";

/*
 * The desktop app's menu wiring (`desktop-menu.tsx`) is loaded only inside the app, so the web
 * console's first load does not carry it. In a browser both components render nothing.
 */
const Bridge = lazy(() => import("./desktop-menu").then((m) => ({ default: m.DesktopBridge })));
const Sync = lazy(() => import("./desktop-menu").then((m) => ({ default: m.DesktopMenuSync })));

/** Root level, inside the session: labels, the signed-out menu, links and updates. */
export function DesktopBridge() {
  if (!isDesktop()) return null;
  return (
    <Suspense fallback={null}>
      <Bridge />
    </Suspense>
  );
}

/** In the console shell: the signed-in menu and its clicks. `actions` by menu id. */
export function DesktopMenuSync({ actions }: { actions: Readonly<Record<string, () => void>> }) {
  if (!isDesktop()) return null;
  return (
    <Suspense fallback={null}>
      <Sync actions={actions} />
    </Suspense>
  );
}
