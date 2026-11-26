/**
 * A sub-nav press (the product bar's topics, the add-on page's navigation) scrolls to its section
 * (owner, 25 Nov, ACA-2380):
 *
 * - smoothly, and as one instant jump under reduced motion (ui.md 5g.11);
 * - landing just under the bars that will be on screen when it arrives: below a pinned bar the
 *   header stays hidden, so the section lands under the bar alone; near the top of the page the
 *   header shows, so it lands under both;
 * - without moving the header: the scroll is the page's, not the visitor's, so the header's
 *   headroom (header.tsx) ignores it, even when it goes up to an earlier section. While it runs
 *   `<html data-nav-scroll>` is set; it is cleared when the page arrives, or at once when the
 *   visitor scrolls, presses or types, so their own scroll is read as usual again.
 *
 * The address takes the section's hash as a native link would, and focus moves to the section so
 * the next Tab starts there.
 */

/** The header stays where it is within this many pixels of the top (its headroom's top zone). */
export const HEAD_TOP_ZONE = 96;

/** Sent on `window` when a sub-nav scroll has ended (arrived or given up to the visitor). */
export const NAV_SCROLL_END = "land:nav-scroll-end";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A custom property of the page wrapper in px (the header's height, the bar's). */
function tokenPx(name: string, fallback: number) {
  const main = document.getElementById("main");
  const v = parseFloat(getComputedStyle(main ?? document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

let finish: (() => void) | null = null;

/** End a running sub-nav scroll at once (a page change starts the new page at its top). */
export function endNavScroll() {
  finish?.();
}

/**
 * The height of the bar that stays stuck under the header while the page scrolls (the product bar,
 * an add-on page's navigation once it shows), else 0. A section reached by a link lands below it.
 */
export function stuckStackHeight(): number {
  return document.querySelector<HTMLElement>(".lk-pbar:not([aria-hidden])")?.offsetHeight ?? 0;
}

/** Whether a sub-nav scroll is running (the header's headroom and the scroll-spies hold still). */
export function navScrolling() {
  return document.documentElement.hasAttribute("data-nav-scroll");
}

/**
 * Scroll to the section with this id. Returns false when there is no such section (the caller then
 * lets the link do what it does natively).
 */
export function scrollToSection(id: string, { barHeight }: { barHeight: number }): boolean {
  const target = id === "main" ? document.getElementById("main") : document.getElementById(id);
  if (!target) return false;
  finish?.();

  const html = document.documentElement;
  const max = html.scrollHeight - window.innerHeight;
  const headH = tokenPx("--ld-header-h", 72);
  const absolute = target.getBoundingClientRect().top + window.scrollY;
  // where the page would stop under the bar alone; near the top the header shows, so under both
  const underBar = Math.min(max, Math.max(0, absolute - barHeight));
  const headShows = id === "main" || underBar <= HEAD_TOP_ZONE;
  const top =
    id === "main" ? 0 : Math.min(max, Math.max(0, absolute - barHeight - (headShows ? headH : 0)));

  html.setAttribute("data-nav-scroll", "");
  html.dataset.head = headShows ? "show" : "hide";

  let frame = 0;
  let still = 0;
  let lastY = window.scrollY;
  const timer = window.setTimeout(() => finish?.(), 2400);
  const stop = () => {
    if (frame) cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    window.removeEventListener("scrollend", stop);
    for (const t of ["wheel", "touchstart", "pointerdown", "keydown"] as const)
      window.removeEventListener(t, stop, true);
    html.removeAttribute("data-nav-scroll");
    finish = null;
    window.dispatchEvent(new Event(NAV_SCROLL_END));
  };
  finish = stop;
  // arrived: the page has not moved for a few frames (`scrollend` where the browser has it)
  const watch = () => {
    const y = window.scrollY;
    still = Math.abs(y - lastY) < 0.5 ? still + 1 : 0;
    lastY = y;
    if (still >= 6) stop();
    else frame = requestAnimationFrame(watch);
  };
  window.addEventListener("scrollend", stop, { once: true });
  // the visitor takes over: their own scroll, press or key is theirs again
  for (const t of ["wheel", "touchstart", "pointerdown", "keydown"] as const)
    window.addEventListener(t, stop, { capture: true, once: true, passive: true });

  window.scrollTo({ top, behavior: reduced() ? "instant" : "smooth" });
  frame = requestAnimationFrame(watch);

  if (window.location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
  // the next Tab starts at the section, as after a native in-page link
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.setAttribute("data-nav-target", "");
  target.focus({ preventScroll: true });
  return true;
}

/**
 * The click handler of a sub-nav link to `#id`: a plain press scrolls (above); a press with a
 * modifier (a new tab or window) is left to the browser.
 */
export function onSectionLink(
  e: {
    button: number;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    preventDefault(): void;
  },
  id: string,
  barHeight: number,
) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (!scrollToSection(id, { barHeight })) return false;
  e.preventDefault();
  return true;
}
