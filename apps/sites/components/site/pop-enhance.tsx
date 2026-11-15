"use client";

import { useEffect, useRef } from "react";

/*
 * A small menu that opens from a header button (the branch switcher) works as a plain <details>
 * without script. With script it follows ui.md "Where a menu opens": Arrow down on the button
 * opens it and moves into the list, the arrows walk the items, Escape and a click outside close it
 * and focus returns to the button; following a link closes it. Nothing is stored, sent or measured.
 */
export function PopEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const details = ref.current?.closest("details");
    if (!details) return;
    const summary = details.querySelector("summary");
    const items = () => [...details.querySelectorAll<HTMLElement>("ul a")];
    const close = (focus: boolean) => {
      if (!details.open) return;
      details.open = false;
      if (focus) summary?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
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
    const onClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest("ul a")) details.open = false;
    };
    details.addEventListener("keydown", onKey);
    details.addEventListener("click", onClick);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      details.removeEventListener("keydown", onKey);
      details.removeEventListener("click", onClick);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, []);
  return <span hidden ref={ref} />;
}
