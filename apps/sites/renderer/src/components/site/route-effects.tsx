"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useState } from "react";

import { applyStoredTheme } from "./theme-switch";
import { safeHash } from "@/src/functions/safe-hash.function";

/*
 * What a document load did for free and a soft navigation (SiteNavLink, next/link) must do itself,
 * once per page change of one academy site (16 Nov 2026):
 *
 *   - the visitor's light / dark choice stays (a language switch replaces the root layout, which
 *     writes the server's `class` on <html> again: `applyStoredTheme` runs before paint);
 *   - the page starts at the top (a link that goes to a `#fragment` keeps its fragment, Back and
 *     Forward keep the scroll the browser remembers);
 *   - focus moves to the page's main heading (the fragment's target, else the main area), so a
 *     keyboard or screen reader visitor starts where a new page would start them;
 *   - a polite live region says the new page's title, in the page's own language (the title is the
 *     academy's own words in that language; there is no frame phrase to translate).
 *
 * Next announces the title too (an assertive `next-route-announcer`); this region replaces it, so
 * that one is hidden from assistive technology. Nothing is stored, sent or measured.
 */

/** The page last seen in this document (`path?query`): the first is the load itself, not a navigation. */
let seen: string | null = null;
/** The address (path and query, no fragment) of that page, as the browser writes it. */
let seenAddress = "";
/** Back / Forward happened since the last page change (the browser keeps the scroll). */
let fromHistory = false;
/** The pending scroll, focus and announcement of the last page change (module level: a development
 *  double mount, or the layout being replaced by a language switch, must not drop it). */
let timer: ReturnType<typeof setTimeout> | null = null;

function Effects({ locale }: { locale: string }) {
  const path = usePathname();
  const search = useSearchParams().toString();
  const key = search ? `${path}?${search}` : path;
  const [said, setSaid] = useState("");

  useEffect(() => {
    // A fragment-only step also fires `popstate`: it is not a page change, so it is not history.
    const pop = () => {
      if (window.location.pathname + window.location.search !== seenAddress) fromHistory = true;
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  // On every render of this component (it renders on each page change and when it speaks).
  useLayoutEffect(() => {
    applyStoredTheme();
  });

  useEffect(() => {
    seenAddress = window.location.pathname + window.location.search;
    if (seen === null || seen === key) {
      seen = key;
      return;
    }
    seen = key;
    const back = fromHistory;
    fromHistory = false;
    // After Next's own scroll and focus for the new page (same commit), and the title's hoist.
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const hash = safeHash(window.location.hash);
      const target = hash ? document.getElementById(hash) : null;
      if (!hash && !back) window.scrollTo(0, 0);
      const heading = document.querySelector<HTMLElement>("#content h1");
      const to = target ?? heading ?? document.getElementById("content");
      if (to) {
        if (!to.hasAttribute("tabindex")) to.setAttribute("tabindex", "-1");
        to.focus({ preventScroll: true });
      }
      document.querySelector("next-route-announcer")?.setAttribute("aria-hidden", "true");
      setSaid(document.title);
    }, 120);
  }, [key]);

  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="sr"
      data-st-route-status=""
      lang={locale}
      role="status"
    >
      {said}
    </div>
  );
}

export function RouteEffects({ locale }: { locale: string }) {
  return (
    <Suspense fallback={null}>
      <Effects locale={locale} />
    </Suspense>
  );
}
