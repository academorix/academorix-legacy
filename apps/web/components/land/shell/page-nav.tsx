"use client";

/**
 * How the site moves between pages and to sections (ui.md 5g.3 "Landing navigation", owner,
 * 26 Nov 2026):
 *
 * 1. A link to another page opens it at its top, at once: the page is put at scrollY 0 while the new
 *    page is committed (a layout effect), so its first paint is already the top, with the header
 *    shown and the product bar at rest. Next's own scroll is not enough: it scrolls only when the new
 *    page's first box is outside the viewport and leaves the page where it was otherwise, and the
 *    header's headroom and the pinned bar were reset after the paint, so the old place flashed and
 *    the bars slid back in. Back and Forward are left to the browser (it restores the old place).
 * 2. A link to a section of the same page (`#id`) scrolls smoothly to it, landing below the stuck
 *    bar (section-scroll.ts); under reduced motion it jumps. The product bar and an add-on page's
 *    navigation handle their own presses.
 * 3. The main content cross-fades in 160 ms (`PageTransition`, React's `<ViewTransition>`); the
 *    header and the stuck bar are captured on their own and do not move (land.css "Page change").
 *    The footer fades out with the page it closes (`PageExit`, ACA-2943): React animates a
 *    `<ViewTransition>` only when part of it is in the viewport, so from the footer (the page's
 *    content all above the screen) the main content's exit was dropped and the page swapped at once.
 *    Only a navigation typed as a page change fades (kit/page-link.tsx); Back and Forward, reduced
 *    motion and browsers without View Transitions swap the page at once. Next 16.3+ needs no config
 *    for this (`experimental.viewTransition` was removed; React's `ViewTransition` ships in the
 *    canary build the App Router uses).
 * 4. Focus moves to the new page's `h1` (made focusable with `tabindex="-1"`), so a screen reader
 *    announces the page and the next Tab starts there.
 */
import {
  ViewTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { usePagePath } from "../util/page-path";
import { PAGE_NAV } from "./page-nav-types";
import { endNavScroll, scrollToSection, stuckStackHeight } from "./section-scroll";

/** Set by a Back or Forward until the page it brings is committed; any press clears it. */
let traversing = false;

const REDUCE = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Whether the visitor asked for reduced motion (false on the server and while hydrating). */
function useReducedMotion() {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCE).matches,
    () => false,
  );
}

/** The new page's heading takes focus without moving the page (it was just put at its top). */
function focusHeading() {
  const h1 = Array.from(document.querySelectorAll<HTMLElement>("#main h1")).find(
    (h) => h.getClientRects().length > 0,
  );
  if (!h1) return;
  if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
  h1.setAttribute("data-page-heading", "");
  h1.focus({ preventScroll: true });
}

/**
 * A press on a link to a section of this page: scroll there smoothly, below the stuck bar. Runs in
 * the capture phase so a `next/link` to `#id` is handled here too (it then sees the press as
 * handled and leaves it). A press with a modifier, a new tab or a download is the browser's.
 */
function onPress(e: MouseEvent) {
  traversing = false;
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
  // the product bar and an add-on page's navigation scroll their own topics (section-scroll.ts)
  if (a.closest(".lk-pbar")) return;
  const url = new URL(a.href, window.location.href);
  const here = window.location;
  if (url.origin !== here.origin || url.pathname !== here.pathname || url.search !== here.search)
    return;
  const id = decodeURIComponent(url.hash.slice(1));
  if (!id) return;
  if (scrollToSection(id, { barHeight: stuckStackHeight() })) e.preventDefault();
}

/** Mount once in the shell, before `<main>`, so its layout effect runs before the page's own. */
export function PageNav() {
  const path = usePagePath();
  const first = useRef(true);

  useEffect(() => {
    const onPop = () => {
      traversing = true;
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("click", onPress, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("click", onPress, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const back = traversing;
    traversing = false;
    endNavScroll();
    // the header at rest (no headroom state, so no slide): its headroom reads again from here
    delete document.documentElement.dataset.head;
    const hash = window.location.hash.length > 1;
    // a link to a section of another page lands on it (Next scrolls to the hash); Back and Forward
    // keep the place the browser restores
    if (!back && !hash) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (hash) return;
    focusHeading();
    // a menu that closes on the change may hand focus back to its button after this: take it again
    const again = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body || active.closest(".ld-header")) focusHeading();
      }),
    );
    return () => cancelAnimationFrame(again);
  }, [path]);

  return null;
}

/**
 * The main content of a page, cross-faded when a link opens another page (land.css "Page change").
 * Keyed by the page's path: the old page exits where it was seen and the new one enters at its top.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const path = usePagePath();
  const reduced = useReducedMotion();
  return (
    <ViewTransition
      key={path}
      default="none"
      enter={reduced ? "none" : { [PAGE_NAV]: "ld-page-in", default: "none" }}
      exit={reduced ? "none" : { [PAGE_NAV]: "ld-page-out", default: "none" }}
      share="none"
      update="none"
    >
      {children}
    </ViewTransition>
  );
}

/**
 * The footer, faded out with the page it closes when a footer link opens another page (ACA-2943).
 *
 * React measures a leaving `<ViewTransition>` before the change and animates it only when part of
 * it is in the viewport. A press on a footer link comes from the bottom of the page, where the
 * footer fills the screen and the page's own content (`PageTransition`) is all above it: that exit
 * was dropped, the new page has no old one to fade from, and the change looked like a cut. Keyed by
 * the path like the content, the footer leaves on every page change; when it is in view it fades
 * out (`ld-page-out`, 160 ms) over the new page, which is already at its top. When it is not in
 * view (a link higher up) React drops this exit and nothing changes. It never enters with a fade:
 * the new page's footer is far below the fold. Back and Forward, and reduced motion, swap at once.
 */
export function PageExit({ children }: { children: ReactNode }) {
  const path = usePagePath();
  const reduced = useReducedMotion();
  return (
    <ViewTransition
      key={path}
      default="none"
      enter="none"
      exit={reduced ? "none" : { [PAGE_NAV]: "ld-page-out", default: "none" }}
      share="none"
      update="none"
    >
      {children}
    </ViewTransition>
  );
}
