"use client";

import { useEffect, useRef } from "react";

/*
 * The phone menu works as a plain <details> without script. With script: Escape and the close
 * button close it and focus returns to the Menu button; the page behind does not scroll while it is
 * open; following a link inside closes it. Nothing is stored, sent or measured.
 */
export function MenuEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const details = ref.current?.closest("details");
    if (!details) return;
    const summary = details.querySelector("summary");
    const close = () => {
      if (!details.open) return;
      details.open = false;
      summary?.focus();
    };
    const onToggle = () => {
      document.documentElement.style.overflow = details.open ? "hidden" : "";
      if (details.open) details.querySelector<HTMLElement>("[data-st-menu-close]")?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onPress = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("[data-st-menu-close]")) close();
      else if (el?.closest("a")) details.open = false;
    };
    details.addEventListener("toggle", onToggle);
    details.addEventListener("keydown", onKey);
    details.addEventListener("click", onPress);
    return () => {
      details.removeEventListener("toggle", onToggle);
      details.removeEventListener("keydown", onKey);
      details.removeEventListener("click", onPress);
      document.documentElement.style.overflow = "";
    };
  }, []);
  return <span hidden ref={ref} />;
}
