"use client";

/**
 * `useScrollScrub` — the small shared piece of a pinned, scroll-scrubbed stage (PAGE-TYPES 8: scroll
 * scrubbing only where a page asks for it). A tall `track` holds one `position: sticky` pin
 * (`[data-scrub-pin]`); while the pin is stuck, the page's scroll is a number `--sp` from 0 (the
 * pin just stuck) to 1 (the pin is about to let go), written on the track. CSS reads that number
 * (`calc()` with `var(--sp)`), so scrolling back plays everything backwards and nothing else runs
 * per frame: one passive scroll listener, one rAF, one custom property.
 *
 * - The stylesheet draws the start state on the server (`--sp` unset reads as 0, in the same boxes,
 *   so nothing snaps at hydration) wherever `@media (scripting: enabled)` holds and the visitor has
 *   not asked for reduced motion; with no script, reduced motion or a short screen (no pin) the
 *   finished picture shows. This hook only writes `--sp`, and marks the track `data-scrub` while it
 *   is scrubbing (a hook for tests and styles, not a switch the layout depends on).
 * - The run (track height minus pin height) and the pin's sticky offset are measured on resize only;
 *   a frame reads just the track's top, then writes the property.
 * - The scroll listener exists only while the track is near the window (IntersectionObserver); out
 *   of range the value rests at 0 (below) or 1 (above), so nothing is left half done.
 *
 * (The `/ai` journey keeps its own loop: its pin also moves a canvas and the words.)
 */
import { useEffect, type RefObject } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

export function useScrollScrub(track: RefObject<HTMLElement | null>, prop = "--sp") {
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const pin = el.querySelector<HTMLElement>("[data-scrub-pin]");
    const mq = window.matchMedia(QUERY);
    let raf = 0;
    let run = 1;
    let stick = 0;
    let near = false;
    let live = false;

    const measure = () => {
      // Whether the pin is really sticky (a short screen gets none) and how far it can travel.
      const sticky = Boolean(pin) && getComputedStyle(pin!).position === "sticky";
      run = sticky ? Math.max(1, el.offsetHeight - pin!.offsetHeight) : 0;
      stick = sticky ? parseFloat(getComputedStyle(pin!).top) || 0 : 0;
    };
    const write = (p: number) => el.style.setProperty(prop, p.toFixed(4));
    const frame = () => {
      raf = 0;
      if (!run) return write(1);
      const top = el.getBoundingClientRect().top;
      write(Math.min(1, Math.max(0, (stick - top) / run)));
    };
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const onResize = () => {
      measure();
      ask();
    };
    const listen = (on: boolean) => {
      if (on === live) return;
      live = on;
      const fn = on ? "addEventListener" : "removeEventListener";
      window[fn]("scroll", ask, { passive: true });
    };
    const io = new IntersectionObserver(
      ([e]) => {
        near = Boolean(e?.isIntersecting);
        listen(near && !mq.matches);
        // Out of range: rest at the end it is past (above the window: 1), or the start (below: 0).
        if (!near) write(e && e.boundingClientRect.top < 0 ? 1 : 0);
        else ask();
      },
      // The pin sticks at the window's top, so the track is "near" from one window below to above.
      { rootMargin: "100% 0px 100% 0px" },
    );
    const ro = new ResizeObserver(onResize);
    const apply = () => {
      if (mq.matches) {
        el.removeAttribute("data-scrub");
        el.style.removeProperty(prop);
        listen(false);
        return;
      }
      el.setAttribute("data-scrub", "");
      measure();
      listen(near);
      ask();
    };

    measure();
    apply();
    io.observe(el);
    ro.observe(el);
    if (pin) ro.observe(pin);
    window.addEventListener("resize", onResize);
    mq.addEventListener("change", apply);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      listen(false);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      mq.removeEventListener("change", apply);
      el.removeAttribute("data-scrub");
      el.style.removeProperty(prop);
    };
  }, [track, prop]);
}
