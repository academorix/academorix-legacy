"use client";

/**
 * The About story's one-time moments (ACA-2336, ui.md 5g.11): a block below the first view is
 * armed (its parts take their start state) and plays once when it comes into view, by the one
 * in-view rule (`useDemoInView`). Nothing loops and nothing replays. A block already on screen
 * when the page starts, reduced motion and no JavaScript all show the settled end state, which is
 * what the HTML holds. The CSS keys on `data-co-arm` / `data-co-play` (src/styles/land/company.css,
 * the About block); `data-motion="moment"` keeps the page's generic card entrance off it.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useDemoInView } from "#components/land/kit/in-view";

export function AboutPlay({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const demo = useDemoInView(ref, { hold: false });
  const { reduced, entered, markChange } = demo;
  // Armed once after mounting, only when the block starts below the first view.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    const r = el.getBoundingClientRect();
    if (r.top >= window.innerHeight) setArmed(true);
  }, [reduced]);
  const play = armed && entered && !reduced;
  useEffect(() => {
    if (play) markChange();
  }, [play, markChange]);
  return (
    <div
      ref={ref}
      className={className}
      data-co-arm={armed && !reduced ? "" : undefined}
      data-co-play={play ? "" : undefined}
      data-motion="moment"
    >
      {children}
    </div>
  );
}
