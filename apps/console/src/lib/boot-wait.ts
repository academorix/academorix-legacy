import { useEffect, useState } from "react";

/*
 * The one boot wait (CTO 27 Nov, ui.md 5g.13: no layout shift). Reads that change the shape of what
 * is already on screen are waited for before it paints, never longer than this: the app strip and
 * set-up mode on a member's first visit on a device (`platform/shell/strip-state.tsx`; repeat visits
 * paint at once from the kept answer), the role home's top section (`home-boot.ts`) and a
 * dashboard's first-run cards (`dashboard-studio.tsx`). Past it the page paints anyway, and a read
 * that answers later does not add to what is painted on this visit.
 */
export const BOOT_WAIT_MS = 1200;

/** True once `BOOT_WAIT_MS` has passed since `enabled` turned on (and kept); false while it is off. */
export function useBootWaited(enabled: boolean): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const id = window.setTimeout(() => setWaited(true), BOOT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [enabled]);
  return enabled && waited;
}
