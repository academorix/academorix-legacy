"use client";

/**
 * One lime action in view, on every landing page (apps/academorix/docs/src/internal/standards/ui.md, "Floating sub-nav pill
 * (landing)": the header; DH-0003; CTO, 1 Dec 2026, ACA-2939 / ACA-2940). While the page's primary
 * call to action (the hero's) is on screen the header's Book a demo is the ghost button; once it has
 * scrolled out of view the header's turns lime, and scrolling back brings the ghost back. A page with
 * no primary action in its hero keeps the header's lime from the start.
 *
 * The kit's shared in-view observer (`watchInView`) on that one button drives it; the swap is a
 * colour change only (the two variants have the same box, `.lk-head-cta`), on `--motion-quick` /
 * `--ease-press`, instant under reduced motion (land/top-nav.css).
 */
import { useEffect, useRef, useState } from "react";

import { watchInView } from "../kit/in-view";
import { useAfterChange } from "../util/use-after-change";

/** The page's primary call to action, when a hero marks it (`Cta primary`). */
export const PRIMARY_CTA = "[data-primary-cta]";

/**
 * The page's primary call to action inside `main`: the one marked `data-primary-cta`, else the
 * first lime action (`data-volt`, kit/cta.tsx) in the hero (the page's first section); null when the
 * hero has none. Pinned by scripts/subnav-pill.test.mjs.
 */
export function findPrimaryCta(main: ParentNode | null): Element | null {
  if (!main) return null;
  const marked = main.querySelector(PRIMARY_CTA);
  if (marked) return marked;
  const hero = main.querySelector("section");
  return hero ? hero.querySelector("[data-volt]") : null;
}

/** The header action's look: ghost while the page's primary action is on screen, else lime. */
export function headerCtaVariant(primaryInView: boolean): "primary" | "ghost" {
  return primaryInView ? "ghost" : "primary";
}

/**
 * True while the page's primary call to action is on screen (below `topInset`, the band the top
 * stack covers). Starts true, so the first paint never shows two limes; a page with none reads
 * false at once. A route change watches the new page from scratch.
 */
export function usePrimaryCtaInView(pathname: string, topInset = 72): boolean {
  const [inView, setInView] = useState(true);
  const restart = useRef<(() => void) | null>(null);
  useEffect(() => {
    let stop = () => {};
    const start = () => {
      const cta = findPrimaryCta(document.getElementById("main"));
      if (!cta) {
        setInView(false);
        stop = () => {};
        return;
      }
      // on screen: some of it shows below the band the top stack covers
      stop = watchInView(cta, (e) =>
        setInView(e.isIntersecting && e.boundingClientRect.bottom > topInset),
      );
    };
    start();
    restart.current = () => {
      stop();
      start();
    };
    return () => {
      restart.current = null;
      stop();
    };
  }, [topInset]);
  useAfterChange(pathname, () => restart.current?.());
  return inView;
}
