"use client";

/**
 * When a carousel on the AI page may move on by itself (apps/academorix/help/src/internal/standards/ui.md 5g.11, Carousels and "In
 * view"). The in-view rule, the hidden tab and reduced motion come from the landing's one motion kit
 * (`useDemoInView`, ACA-2385): it starts when 25 % of the carousel or 200 px of it is on screen, stops
 * when none of it is, and a return starts a new `round` (the current slide's wait and scan start
 * again). Never under reduced motion, never while keyboard focus is inside it, and never after the
 * person pressed Pause (a tap on a phone counts as Pause). A mouse resting over it holds it while it
 * rests there (ui.md 5g.11, "pauses on hover", follow-up 49). A click on a tab or step is a choice,
 * not a pause, so the kit's own hold (any focus) is off here and only keyboard focus holds.
 * The carousel waits its hold time (the tab's progress line) only while `running` is true.
 */
import { useEffect, useState, type RefObject } from "react";

import { useDemoInView, useTabHidden } from "#components/land/kit/in-view";

export function useAutoplay(root: RefObject<HTMLElement | null>) {
  const demo = useDemoInView(root, { hold: false });
  const hidden = useTabHidden();
  const [focus, setFocus] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    // On a phone, a tap on the carousel pauses it (apps/academorix/help/src/internal/standards/ui.md 5g.2, phone layouts); a scroll does not.
    let down: { x: number; y: number } | null = null;
    const touch = (e: PointerEvent) => {
      down = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
    };
    const tap = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) setPlaying(false);
      down = null;
    };
    // Keyboard focus only: a mouse click focuses a tab too, and must not freeze the carousel.
    const fin = () => setFocus(Boolean(el.querySelector(":focus-visible")));
    const fout = () => requestAnimationFrame(fin);
    const enter = (e: PointerEvent) => e.pointerType === "mouse" && setHover(true);
    const leave = () => setHover(false);
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerdown", touch);
    el.addEventListener("pointerup", tap);
    el.addEventListener("focusin", fin);
    el.addEventListener("focusout", fout);
    return () => {
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", touch);
      el.removeEventListener("pointerup", tap);
      el.removeEventListener("focusin", fin);
      el.removeEventListener("focusout", fout);
    };
  }, [root]);

  const { reduced, inView: onScreen, round, markChange } = demo;
  const visible = !hidden;

  return {
    /** Reduced motion (and the server's first paint): no autoplay at all, manual tabs only. */
    reduced,
    /** The person's own choice (the Pause / Play button). */
    playing,
    setPlaying,
    /** In view and the tab shown: a slide's one-time scan may play (a hover does not stop it). */
    live: onScreen && visible && !reduced,
    /** 0 before the carousel was first in view; +1 on each return. */
    round,
    /** Tell the motion check the first visible change happened (the first scan). */
    markChange,
    /** Whether the current progress bar is moving now. */
    running: playing && !reduced && !focus && !hover && onScreen && visible,
  };
}
