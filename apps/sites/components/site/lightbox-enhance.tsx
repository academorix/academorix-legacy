"use client";

import { useEffect, useRef } from "react";

/*
 * The gallery's lightbox works without script: each picture is a `:target` overlay (the address's
 * fragment opens it, Close and the scrim link back to the picture's tile). With script it behaves
 * as the Overlays rule asks: focus moves into the open picture, Tab stays inside it, Escape closes
 * it, focus returns to the tile it was opened from, and the page behind does not scroll. Nothing is
 * stored, sent or measured.
 */
export function LightboxEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = ref.current?.closest("section");
    if (!root) return;
    const open = (): HTMLElement | null => {
      const id = decodeURIComponent(location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      return el && el.classList.contains("w9-lbw") && root.contains(el) ? el : null;
    };
    const onHash = () => {
      const box = open();
      document.documentElement.style.overflow = box ? "hidden" : "";
      if (box) box.querySelector<HTMLElement>("[data-st-lb-close]")?.focus();
      else {
        // Closed: back to the tile it was opened from (the close link's fragment).
        const id = decodeURIComponent(location.hash.slice(1));
        const tile = id ? document.getElementById(id) : null;
        if (tile && root.contains(tile) && tile.tagName === "A") tile.focus();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const box = open();
      if (!box) return;
      if (e.key === "Escape") {
        e.preventDefault();
        box.querySelector<HTMLAnchorElement>("[data-st-lb-close]")?.click();
        return;
      }
      if (e.key !== "Tab") return;
      const all = [...box.querySelectorAll<HTMLElement>(".w9-lb a[href]")];
      if (!all.length) return;
      const first = all[0]!;
      const last = all[all.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!box.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("hashchange", onHash);
    document.addEventListener("keydown", onKey);
    onHash();
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = "";
    };
  }, []);
  return <span hidden ref={ref} />;
}
