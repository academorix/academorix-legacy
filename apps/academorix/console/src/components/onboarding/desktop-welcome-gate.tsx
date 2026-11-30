import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";

import { useWelcomePending } from "@/functions/desktop-welcome.function";

// Only an install that has not seen the welcome ever loads it (and never a browser). The web
// build has no welcome at all: `__DESKTOP__` is false outside the desktop app's build.
const DesktopWelcome = __DESKTOP__ ? lazy(() => import("./desktop-welcome")) : null;

/** The app starts under the welcome a moment after it opens, so the opening is not slowed. */
const BOOT_AFTER_MS = 2500;

/**
 * The first-run welcome sits over the app until it is finished or skipped. The app boots
 * underneath it (inert, out of the accessibility tree), so when the welcome ends the sign-in
 * screen is already there: no loader in between. Without a welcome it is a pass-through.
 */
export function DesktopWelcomeGate({ children }: { children: ReactNode }) {
  const pending = useWelcomePending();
  const [booted, setBooted] = useState(!pending);
  // No welcome (any more): boot now, a guarded set while rendering. With one, boot after a beat.
  if (!booted && !pending) setBooted(true);
  useEffect(() => {
    if (booted || !pending) return;
    const id = window.setTimeout(() => setBooted(true), BOOT_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [pending, booted]);

  // While the welcome shows, nothing of the app underneath may appear over it (`styles.css`).
  useEffect(() => {
    if (!pending) return;
    document.documentElement.dataset.welcome = "";
    return () => {
      delete document.documentElement.dataset.welcome;
    };
  }, [pending]);

  // One shape in every state, so the app underneath is never remounted when the welcome ends.
  return (
    <>
      {booted ? (
        <div aria-hidden={pending || undefined} className="contents" inert={pending}>
          {children}
        </div>
      ) : null}
      {pending && DesktopWelcome ? (
        <Suspense fallback={<div className="desktop-welcome fixed inset-0 bg-background" />}>
          <DesktopWelcome />
        </Suspense>
      ) : null}
    </>
  );
}
