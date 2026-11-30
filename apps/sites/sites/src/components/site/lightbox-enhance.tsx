"use client";

import { useEffect, useRef } from "react";
import { safeHash } from "@/src/functions/safe-hash.function";

/*
 * The gallery's lightbox works without script: each picture is a `:target` overlay (the address's
 * fragment opens it, Close and the scrim link back to the picture's tile). With script it behaves
 * as the Overlays rule asks: focus moves into the open picture, Tab stays inside it, Escape closes
 * it, focus returns to the tile it was opened from, and the page behind neither scrolls nor takes
 * focus or clicks (every element outside the open picture's branch is `inert` until it closes).
 * `aria-modal` is set only here, while that holds: without script the overlay is a plain dialog and
 * claims no more than it does. Nothing is stored, sent or measured; no cookie, nothing third-party.
 */

/** Marks everything outside `box` inert (siblings of each ancestor up to body); returns the undo. */
export function inertOutside(box: HTMLElement): () => void {
  const marked: HTMLElement[] = [];
  let node: HTMLElement | null = box;
  while (node && node !== document.body) {
    const parent: HTMLElement | null = node.parentElement;
    if (!parent) break;
    for (const sib of parent.children) {
      if (sib === node || !(sib instanceof HTMLElement) || sib.inert) continue;
      sib.inert = true;
      marked.push(sib);
    }
    node = parent;
  }
  return () => {
    for (const el of marked) el.inert = false;
  };
}

export function LightboxEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = ref.current?.closest("section");
    if (!root) return;
    const open = (): HTMLElement | null => {
      const id = safeHash(location.hash);
      const el = id ? document.getElementById(id) : null;
      return el && el.classList.contains("w9-lbw") && root.contains(el) ? el : null;
    };
    let release: (() => void) | null = null;
    const onHash = () => {
      const box = open();
      document.documentElement.style.overflow = box ? "hidden" : "";
      release?.();
      for (const d of root.querySelectorAll(".w9-lb[aria-modal]")) d.removeAttribute("aria-modal");
      release = box ? inertOutside(box) : null;
      box?.querySelector(".w9-lb")?.setAttribute("aria-modal", "true");
      if (box) box.querySelector<HTMLElement>("[data-st-lb-close]")?.focus();
      else {
        // Closed: back to the tile it was opened from (the close link's fragment).
        const id = safeHash(location.hash);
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
      release?.();
      for (const d of root.querySelectorAll(".w9-lb[aria-modal]")) d.removeAttribute("aria-modal");
    };
  }, []);
  return <span hidden ref={ref} />;
}
