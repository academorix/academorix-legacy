import { lazy, Suspense, type ReactNode } from "react";

import { useWelcomePending } from "@/lib/desktop-welcome";

// Only an install that has not seen the welcome ever loads it (and never a browser).
const DesktopWelcome = lazy(() => import("./desktop-welcome"));

/** Shows the welcome instead of the app until it is finished or skipped; a pass-through after. */
export function DesktopWelcomeGate({ children }: { children: ReactNode }) {
  const pending = useWelcomePending();
  if (!pending) return children;
  return (
    <Suspense fallback={<div className="h-dvh bg-background" />}>
      <DesktopWelcome />
    </Suspense>
  );
}
