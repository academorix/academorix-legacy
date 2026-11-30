import { RISE } from "@/src/constants/motion-tokens.constant";

/*
 * When a `Rise` block starts, in milliseconds (ui.md 5g.11 "Motion", the kit's `mk-rise`). Plain data
 * and arithmetic with no Reanimated import, so a node test can read it (`rise-delay.test.ts`).
 */

/**
 * The wait before the block at `index` starts: the first block's own wait plus `RISE.staggerMs` for each
 * block before it, the stagger capped at `RISE.maxStaggerMs` so a long screen is not slow to settle.
 * Under reduced motion there is no wait: the block is shown settled at once.
 */
export function riseDelayMs(index: number, reduced: boolean): number {
  if (reduced) return 0;
  const steps = Number.isFinite(index) ? Math.max(0, Math.round(index)) : 0;
  return RISE.firstDelayMs + Math.min(steps * RISE.staggerMs, RISE.maxStaggerMs);
}
