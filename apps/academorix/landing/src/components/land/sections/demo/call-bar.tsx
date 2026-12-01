"use client";

/**
 * The bar of `demoCall`: one part per stretch of the call, its width the stretch's share. A picture
 * with one accessible name (the parts in words); the parts themselves are hidden from assistive
 * technology.
 *
 * Motion (ui.md 5g.11, ACA-2385): the parts grow once from the reading-start edge over
 * `--motion-sweep`, 80 ms apart, when the bar first meets the shared in-view rule (`useDemoInView`).
 * The resting state is the full bar: the server render, a thumbnail and reduced motion draw it so.
 * The bar is only drawn empty when, once the page is interactive, it is still below the fold; a bar
 * already on screen stays as it is, so nothing on view ever disappears to grow back.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { useDemoInView } from "#components/land/kit/in-view";

export function DemoCallBar({ label, shares }: { label: string; shares: readonly number[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const demo = useDemoInView(ref, { hold: false });
  const [armed, setArmed] = useState(false);
  const checked = useRef(false);

  // Once motion is known to be allowed (never on the server, never under reduced motion).
  useEffect(() => {
    if (demo.reduced || checked.current) return;
    checked.current = true;
    const el = ref.current;
    if (el && el.getBoundingClientRect().top >= window.innerHeight) setArmed(true);
  }, [demo.reduced]);

  const grow = armed && !demo.reduced ? (demo.entered ? "run" : "wait") : undefined;
  const { markChange } = demo;
  useEffect(() => {
    if (grow === "run") markChange();
  }, [grow, markChange]);

  return (
    <div ref={ref} aria-label={label} className="dm-call-bar" data-grow={grow} role="img">
      {shares.map((share, i) => (
        <span key={i} style={{ "--dm-share": share, "--dm-i": i } as CSSProperties} />
      ))}
    </div>
  );
}
