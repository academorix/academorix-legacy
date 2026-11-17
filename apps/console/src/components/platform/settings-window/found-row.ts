import { useEffect, useState, type RefObject } from "react";
import { useLocation } from "react-router";

import { rowIdFromHash } from "./model";

/*
 * The found row (UI-STANDARD-NOTICE, R1 to R12), for the rows that have an element id today: the
 * framework pages' rows (`#setting-<key>`, spec 049). A link, a search result or a reload lands on
 * `/settings/<page>#<row>`; this hook waits for the row to be drawn (the page may still be loading),
 * scrolls it into the upper third of the window's body (R2), puts it on a `--accent-soft` band with the
 * label underlined in `--mark` (R3), moves focus to its first control (R5), and clears the mark when
 * the person changes the setting, clicks or moves focus elsewhere, or finds another row (R6, R7).
 * No timer, no pulse. Reduced motion: the mark appears at once.
 *
 * Registry rows (the 35 pages) are pages, not rows: they carry no row ids, so a link to one lands on
 * the page. A page that gives its rows ids (`id="setting-…"` or any `id`) is found by the same address;
 * nothing else changes.
 */

const BAND = [
  "bg-accent-soft",
  "transition-colors",
  "duration-150",
  "motion-reduce:transition-none",
  "[&_label]:underline",
  "[&_label]:decoration-(--mark)",
  "[&_label]:decoration-2",
  "[&_label]:underline-offset-[3px]",
] as const;

const FOCUSABLE = "input,button,select,textarea,[tabindex]:not([tabindex='-1'])";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The mark is put on and taken off the element directly: the row belongs to a page this window does not own. */
function mark(el: HTMLElement) {
  el.classList.add(...BAND);
  el.setAttribute("data-found", "true");
}
function unmark(el: HTMLElement) {
  el.classList.remove(...BAND);
  el.removeAttribute("data-found");
}

const labelOf = (el: HTMLElement) =>
  el.getAttribute("data-setting-label") ??
  el.querySelector("label")?.textContent?.trim() ??
  el.getAttribute("aria-label") ??
  "";

/** Scrolls `el` so it sits a third of the way down `scroller`, never under the window's sticky bar. */
function scrollToUpperThird(scroller: HTMLElement, el: HTMLElement) {
  const box = scroller.getBoundingClientRect();
  const at = el.getBoundingClientRect();
  scroller.scrollTo({
    top: scroller.scrollTop + (at.top - box.top) - box.height / 3,
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}

/**
 * Watches the address; returns the label of the found row for the live region ("Found: …"), or null.
 * `scroller` is the window's scrolling body.
 */
export function useFoundRow(scroller: RefObject<HTMLElement | null>): string | null {
  const { hash } = useLocation();
  const rowId = rowIdFromHash(hash);
  const [found, setFound] = useState<string | null>(null);

  useEffect(() => {
    if (!rowId) return;
    let marked: HTMLElement | null = null;
    let release: (() => void) | null = null;

    const clear = () => {
      release?.();
      release = null;
      if (marked) unmark(marked);
      marked = null;
      setFound(null);
    };

    const apply = (): boolean => {
      const el = document.getElementById(rowId);
      if (!el) return false;
      marked = el;
      mark(el);
      if (scroller.current) scrollToUpperThird(scroller.current, el);
      el.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
      setFound(labelOf(el));
      // Leaves when the person changes the setting, clicks elsewhere or moves focus elsewhere.
      const outside = (e: Event) => {
        if (!el.contains(e.target as Node)) clear();
      };
      const changed = () => clear();
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("focusin", outside, true);
      el.addEventListener("change", changed);
      release = () => {
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("focusin", outside, true);
        el.removeEventListener("change", changed);
      };
      return true;
    };

    let observer: MutationObserver | null = null;
    let giveUp: number | undefined;
    if (!apply()) {
      // The page is still loading its rows: wait for the row, for a few seconds at most.
      observer = new MutationObserver(() => {
        if (apply()) observer?.disconnect();
      });
      observer.observe(scroller.current ?? document.body, { childList: true, subtree: true });
      giveUp = window.setTimeout(() => observer?.disconnect(), 8000);
    }
    return () => {
      observer?.disconnect();
      window.clearTimeout(giveUp);
      clear();
    };
  }, [rowId, scroller]);

  return found;
}
