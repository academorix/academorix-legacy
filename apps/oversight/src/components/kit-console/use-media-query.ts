// Local copy: to be replaced by the shared UI kit after launch (see apps/console/src/components/dashboard/crud/use-media-query.ts)
import { useSyncExternalStore } from "react";

/** Live `matchMedia` result; `false` before the page is drawn. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** md breakpoint (768px): tables above, stacked cards below. */
export const useIsDesktopTable = () => useMediaQuery("(min-width: 768px)");
