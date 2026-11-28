"use client";

import { useEffect } from "react";

/*
 * One accent action in view at a time (owner rule 5, 15 Nov): the phone's sticky booking bar steps
 * aside while a section's own primary button (`data-st-primary`) is on screen and comes back when
 * it scrolls away. Without script the bar simply stays. Nothing is stored, sent or measured.
 */
export function StickyEnhance() {
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>("[data-st-sticky]");
    const primaries = [...document.querySelectorAll<HTMLElement>("[data-st-primary]")];
    if (!bar || !primaries.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) seen.add(e.target);
        else seen.delete(e.target);
      }
      bar.toggleAttribute("data-st-hide", seen.size > 0);
    });
    for (const el of primaries) io.observe(el);
    return () => {
      io.disconnect();
      bar.removeAttribute("data-st-hide");
    };
  }, []);
  return null;
}
