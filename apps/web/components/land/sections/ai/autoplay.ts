"use client";

/**
 * When a carousel on the AI page may move on by itself (docs/standards/ui.md, Carousels): never under
 * reduced motion, and never while the pointer is over it, focus is inside it, it is off screen, the
 * tab is hidden or the person pressed Pause (a tap on a phone counts as Pause). The progress bar of the current tab is a CSS animation
 * whose play state follows `running`; its end moves the carousel on, so the bar and the change can
 * never disagree.
 */
import { useEffect, useState, type RefObject } from "react";

export function useAutoplay(root: RefObject<HTMLElement | null>) {
  const [reduced, setReduced] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [visible, setVisible] = useState(true);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReduced(mq.matches);
    onMotion();
    mq.addEventListener("change", onMotion);
    const enter = (e: PointerEvent) => {
      if (e.pointerType === "mouse") setHover(true);
    };
    // On a phone, a tap on the carousel pauses it (docs/standards/ui.md 5g.2); a scroll does not.
    let down: { x: number; y: number } | null = null;
    const touch = (e: PointerEvent) => {
      down = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
    };
    const tap = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) setPlaying(false);
      down = null;
    };
    const leave = () => setHover(false);
    const fin = () => setFocus(el.matches(":focus-within"));
    const fout = () => requestAnimationFrame(fin);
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
    running: playing && !reduced && !hover && !focus && onScreen && visible,
  };
}
