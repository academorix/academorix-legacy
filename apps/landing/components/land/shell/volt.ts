"use client";

import { useEffect, useRef, useState } from "react";

import { useAfterChange } from "../util/use-after-change";

/**
 * A lime closing slab (the closing band, `.lk-cta` / `.mod-cta`, or anything marked
 * `data-ld-lime-slab`): while one is on screen the header's action is outline again, because the
 * slab is the lime and its own button is ink (PAGE-TYPES 11).
 */
const WATCHED = "[data-volt], [data-ld-lime-slab], .lk-cta, .mod-cta, .ig-close";

/**
 * One lime action per view: true while one of the page's own lime actions (a `data-volt` call to
 * action inside `#main`, or a lime closing slab) is on screen. The header's "Book a demo" and the stuck product bar's
 * button step down to an outline button while it is. Starts true, so the first paint never shows
 * two limes; the step changes colour only, never size.
 *
 * `topInset` is the band at the top of the viewport that hides content (the header, or the stuck
 * product bar): a lime action under it does not count as on screen.
 */
export function useOtherVolt(pathname: string, topInset = 72) {
  const [others, setOthers] = useState(true);
  const restart = useRef<(() => void) | null>(null);
  useEffect(() => {
    let stop = () => {};
    const start = () => {
      const main = document.getElementById("main");
      if (!main) {
        stop = () => {};
        return;
      }
      const visible = new Set<Element>();
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) visible.add(e.target);
            else visible.delete(e.target);
          }
          setOthers(visible.size > 0);
        },
        { rootMargin: `-${topInset}px 0px 0px 0px` },
      );
      const observeAll = () => main.querySelectorAll(WATCHED).forEach((el) => io.observe(el));
      observeAll();
      const mo = new MutationObserver(observeAll);
      mo.observe(main, { childList: true, subtree: true });
      const t = setTimeout(() => setOthers(visible.size > 0), 250);
      stop = () => {
        clearTimeout(t);
        io.disconnect();
        mo.disconnect();
      };
    };
    start();
    // a route change watches the new page from scratch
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
  return others;
}
