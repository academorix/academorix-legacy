"use client";

/**
 * The track of "Life of a mark" with its runner: one lime slash that travels the five nodes once,
 * the first time the track comes into view (`useDemoInView`; a one-time run, not a loop, so it is
 * not held by hover or focus). Until then, on phones and under reduced motion the slash is not
 * drawn at all (src/styles/land/verification.css `.vf-runner`): the steps are the content.
 */
import { cn } from "@heroui/styles";
import { useRef, type ReactNode } from "react";

import { useDemoInView } from "#components/land/kit/in-view";

export function LifeTrack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const view = useDemoInView(ref, { hold: false });
  const run = view.entered && !view.reduced;
  return (
    <div ref={ref} className={cn("vf-life-wrap", run && "is-run")}>
      <span aria-hidden="true" className="vf-runner" onAnimationStart={view.markChange} />
      {children}
    </div>
  );
}
