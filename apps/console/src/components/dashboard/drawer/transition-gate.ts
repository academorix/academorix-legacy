/*
 * Overlay sequencing. A react-aria Modal / AlertDialog that opens while a Sheet is still
 * animating out fails to open (agent-m1 hit this: "Edit" in the branch drawer). Every
 * overlay layer reports its enter/exit animation here; anything that opens next —
 * a stacked layer, a confirm dialog, the next route overlay — awaits `whenOverlaysIdle()`.
 *
 * The Sheet reports `onAnimationEnd` 500ms (its transition) after an open change; the
 * gate also has a ceiling so a layer that unmounts mid-animation can't wedge it.
 */

const animating = new Map<string, ReturnType<typeof setTimeout>>();
let waiters: (() => void)[] = [];

/** Ceiling on how long one layer may hold the gate (the Sheet transition is 500ms). */
const MAX_HOLD_MS = 900;

function flush() {
  if (animating.size > 0) return;
  const w = waiters;
  waiters = [];
  for (const resolve of w) resolve();
}

/** Mark a layer as animating (entering or exiting). */
export function holdOverlayGate(layerId: string) {
  const prior = animating.get(layerId);
  if (prior) clearTimeout(prior);
  animating.set(
    layerId,
    setTimeout(() => releaseOverlayGate(layerId), MAX_HOLD_MS),
  );
}

/** The layer's animation finished (or it unmounted). */
export function releaseOverlayGate(layerId: string) {
  const t = animating.get(layerId);
  if (t) clearTimeout(t);
  animating.delete(layerId);
  flush();
}

/** Resolves once no overlay is entering or leaving. */
export function whenOverlaysIdle(): Promise<void> {
  if (animating.size === 0) return Promise.resolve();
  return new Promise((resolve) => waiters.push(resolve));
}
