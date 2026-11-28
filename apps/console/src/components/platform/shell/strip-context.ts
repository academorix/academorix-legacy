import { createContext, useContext } from "react";

import type { StripKind, StripVariant } from "./strip-model";

/*
 * The page visit's app-strip decision (`strip-state.tsx`), read by the strip's slot and by set-up
 * mode's readers (`dashboard/setup/setup-visit.tsx`). Its own module so the readers do not load
 * the banners.
 */

export interface StripDecision {
  /** The banner in the slot; null for none; undefined while the first visit waits (held). */
  kind: StripKind | null | undefined;
  /** The look of that banner (`STRIP_VARIANTS`); null for its default look or a banner with one. */
  variant: StripVariant | null;
  /** Set-up mode on this page visit; null while it is being decided (at most the boot wait). */
  setup: boolean | null;
  /** Ends the boot wait now (the role home's own wait ran out): what is undecided is decided as none. */
  close(): void;
}

export const StripContext = createContext<StripDecision | null>(null);

/** The decision, or null outside the console's shell (a test, a page shown on its own). */
export function useStripDecision(): StripDecision | null {
  return useContext(StripContext);
}
