"use client";

/**
 * When a carousel on the AI page may move on by itself (docs/standards/ui.md 5g.11, Carousels): never under
 * reduced motion, and never while keyboard focus is inside it, it is off screen, the tab is hidden or
 * the person pressed Pause (a tap on a phone counts as Pause). A mouse resting over it holds it while
 * it rests there (ui.md 5g.11, "pauses on hover", asked for again in follow-up 49; the owner's 15 Nov note
 * said it kept moving); a click on a tab or step is a choice, not a pause. The carousel
 * waits its hold time (a timer) only while `running` is true and moves on when it ends.
 */
import { useEffect, useState, type RefObject } from "react";

export function useAutoplay(root: RefObject<HTMLElement | null>) {
  const [reduced, setReduced] = useState(false);
  const [focus, setFocus] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [visible, setVisible] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReduced(mq.matches);
    onMotion();
    mq.addEventListener("change", onMotion);
    // On a phone, a tap on the carousel pauses it (docs/standards/ui.md 5g.2, phone layouts); a scroll does not.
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
    const io = new IntersectionObserver(([e]) => setOnScreen(Boolean(e?.isIntersecting)), {
      threshold: 0.35,
    });
    io.observe(el);
    const onVis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => {
      mq.removeEventListener("change", onMotion);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerdown", touch);
      el.removeEventListener("pointerup", tap);
      el.removeEventListener("focusin", fin);
      el.removeEventListener("focusout", fout);
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [root]);

  return {
    /** Reduced motion: no autoplay at all, manual tabs only. */
    reduced,
    /** The person's own choice (the Pause / Play button). */
    playing,
    setPlaying,
    /** Whether the current progress bar is moving now. */
    running: playing && !reduced && !focus && !hover && onScreen && visible,
  };
}
