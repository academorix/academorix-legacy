"use client";

import { useEffect, useRef } from "react";

/*
 * A small menu that opens from a header button (the branch switcher) works as a plain <details>
 * without script. With script it follows ui.md "Where a menu opens": Arrow down on the button
 * opens it and moves into the list, the arrows walk the items, Escape and a click outside close it
 * and focus returns to the button; following a link closes it. Nothing is stored or sent; the only thing
 * measured is the room a long menu (the language menu) has on its side of the button. It also serves
 * the Verified academy chip's popover (src/components/site/frame.tsx): its link carries `data-pop-item`.
 */
export function PopEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const details = ref.current?.closest("details");
    if (!details) return;
    const summary = details.querySelector("summary");
    const items = () => [...details.querySelectorAll<HTMLElement>("ul a, [data-pop-item]")];
    const close = (focus: boolean) => {
      if (!details.open) return;
      details.open = false;
      if (focus) summary?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Only an open popover takes the key: the phone menu around the Verified chip closes on the
        // next press, not together with it.
        if (!details.open) return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (!details.open) details.open = true;
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      const next =
        at < 0
          ? e.key === "ArrowDown"
            ? 0
            : list.length - 1
          : (at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
      list[next]?.focus();
    };
    const onOutside = (e: PointerEvent) => {
      if (!details.contains(e.target as Node)) close(false);
    };
    const onPress = (e: MouseEvent) => {
      // The phone sheet's scrim belongs to the <details> itself: a press on it closes the sheet.
      if (e.target === details) {
        close(true);
        return;
      }
      if ((e.target as HTMLElement | null)?.closest("ul a")) details.open = false;
    };
    // A long list (the fifteen languages) never runs off the screen: it takes the room there is on the
    // side it opens to (below its button, or above it in the footer), and scrolls inside itself.
    const onToggle = () => {
      const list = details.querySelector<HTMLElement>("ul.st-langmenu");
      if (!list || !details.open || !summary) return;
      const r = summary.getBoundingClientRect();
      const room = details.classList.contains("st-langpop-up")
        ? r.top - 16
        : window.innerHeight - r.bottom - 16;
      list.style.maxHeight = `${Math.max(160, Math.min(480, Math.floor(room) - 8))}px`;
    };
    details.addEventListener("toggle", onToggle);
    details.addEventListener("keydown", onKey);
    details.addEventListener("click", onPress);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      details.removeEventListener("toggle", onToggle);
      details.removeEventListener("keydown", onKey);
      details.removeEventListener("click", onPress);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, []);
  return <span hidden ref={ref} />;
}
