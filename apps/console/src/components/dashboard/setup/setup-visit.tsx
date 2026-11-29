import { useStripDecision } from "@/components/platform/shell/strip-context";

import { useSetup } from "./use-setup";

/*
 * Set-up mode, decided once per page visit (R1-45; CTO 27 Nov, ui.md 5g.13: no layout shift). The
 * set-up strip sits above the top bar, and the role home shows the set-up card and the taller band
 * in set-up mode: if either followed the readiness read live, its answer would push painted content
 * down. So the console takes one decision per page visit beside the app strip's
 * (`platform/shell/strip-model.ts`, `strip-state.tsx`) and every part reads it here:
 *
 *   - A repeat visit takes the answer this device kept for the member and academy at once; a read
 *     that disagrees inside the boot wait corrects it (rare).
 *   - A member's first visit here waits for the read, at most the boot wait.
 *   - A later page takes the read's answer in the same render as the page. Once taken, a visit's
 *     decision never changes after the wait: going live (or a slow answer) shows on the next page.
 *     Meanwhile the set-up guide at the rail's foot, outside the page, follows the read live, so
 *     the way to finish set-up is always there.
 */

export interface SetupVisitValue {
  /** Set-up mode on this page visit; null while it is being decided (at most the boot wait). */
  decided: boolean | null;
  /** Ends the boot wait now (the role home's own boot wait ran out first): undecided means not in set-up mode. */
  close(): void;
}

/**
 * This page visit's set-up mode decision. Outside the console's shell (a test, a page shown on its
 * own) it follows the read: undecided until it answers.
 */
export function useSetupVisit(): SetupVisitValue {
  const shared = useStripDecision();
  const setup = useSetup();
  if (shared) return { decided: shared.setup, close: shared.close };
  return { decided: setup.settled ? setup.active : null, close: noop };
}

const noop = () => undefined;
