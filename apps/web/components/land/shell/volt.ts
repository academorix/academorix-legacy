"use client";

import { useEffect, useState } from "react";

/**
 * One lime action per view: true while one of the page's own lime actions (a `data-volt` call to
 * action inside `#main`) is on screen. The header's "Book a demo" and the stuck product bar's
 * button step down to an outline button while it is. Starts true, so the first paint never shows
 * two limes; the step changes colour only, never size.
 *
 * `topInset` is the band at the top of the viewport that hides content (the header, or the stuck
 * product bar): a lime action under it does not count as on screen.
 */
export function useOtherVolt(pathname: string, topInset = 72) {
  const [others, setOthers] = useState(true);
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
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
    const observeAll = () => main.querySelectorAll("[data-volt]").forEach((el) => io.observe(el));
    observeAll();
    const mo = new MutationObserver(observeAll);
    mo.observe(main, { childList: true, subtree: true });
    const t = setTimeout(() => setOthers(visible.size > 0), 250);
    return () => {
      clearTimeout(t);
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname, topInset]);
  return others;
}
