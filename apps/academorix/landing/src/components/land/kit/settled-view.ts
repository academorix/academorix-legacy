/**
 * The settled-view net of the landing's entrances (ACA-2815, "demos that did not draw at 1440").
 *
 * The entrance runtimes (`./enter-client`, `./motion-client`) hide a part below the fold and show it
 * when an IntersectionObserver says it is in view. An observer can miss: a very fast scroll, a
 * capture that jumps, a tab restored from the back-forward cache, a layout that settles after the
 * observer last looked. A part left hidden, or a number left at its start value, is then a blank
 * half-page. The animation is only an extra; the settled page must not depend on it.
 *
 * This is the second, independent check: after a scroll, when the scroll ends, after a resize, a
 * page show, a tab coming back and a few moments after the page loads, each runtime asks
 * `viewVerdict` for the parts it still waits on, from their own rect, and enters the ones that are
 * on screen (`seen`) or already above it (`passed`). It never moves, hides or replays anything: it
 * only does, late, what the observer would have done.
 *
 * Pure verdict (`viewVerdict`, unit-tested in scripts/__tests__/settled-view.test.mjs) plus one
 * scheduler (`onViewSettled`) that collapses every trigger into at most one call per frame.
 */
import { meetsInView } from "./in-view";

/** The part of a box the verdict reads (a `DOMRect`, or a plain object in a test). */
export interface ViewBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

/**
 * - `passed`: the box is entirely above the window (it was scrolled past): enter it at once, settled.
 * - `seen`: enough of it is on screen by the one in-view rule (25 % of it or 200 px): play it.
 * - `wait`: not yet, or it has no box at all (`display: none`, collapsed): leave it alone.
 */
export type ViewVerdict = "passed" | "seen" | "wait";

/**
 * What to do with a box that still waits for its entrance, from its rect and the window size.
 * The same rule as the observers (`meetsInView`), read from the rect so it holds when they miss.
 */
export function viewVerdict(r: ViewBox, windowWidth: number, windowHeight: number): ViewVerdict {
  if (r.width <= 0 || r.height <= 0) return "wait";
  if (r.bottom <= 0) return "passed";
  const across = r.left < windowWidth && r.right > 0;
  const visible = Math.min(r.bottom, windowHeight) - Math.max(r.top, 0);
  return across && meetsInView(visible, r.height) ? "seen" : "wait";
}

/** Moments after the page starts when the net looks once more, whatever the visitor does (ms). */
export const SETTLE_CHECKS_MS: readonly number[] = [350, 1200, 3200];

/**
 * Call `run` (at most once per frame) after a scroll, when a scroll ends, after a resize, on page
 * show and load, when the tab becomes visible, and at `SETTLE_CHECKS_MS` after this call. Returns
 * the cleanup. `run` reads every rect first and writes after.
 */
export function onViewSettled(run: () => void): () => void {
  let raf = 0;
  const queue = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      run();
    });
  };
  const onVisible = () => {
    if (!document.hidden) queue();
  };
  const timers = SETTLE_CHECKS_MS.map((ms) => window.setTimeout(queue, ms));
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("scrollend", queue, { passive: true });
  window.addEventListener("resize", queue, { passive: true });
  window.addEventListener("load", queue);
  window.addEventListener("pageshow", queue);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    for (const t of timers) window.clearTimeout(t);
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener("scroll", queue);
    window.removeEventListener("scrollend", queue);
    window.removeEventListener("resize", queue);
    window.removeEventListener("load", queue);
    window.removeEventListener("pageshow", queue);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
