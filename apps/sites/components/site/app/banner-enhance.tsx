"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { APPBAR_KEY } from "./banner-script";

/*
 * Wires the app banner's close button. The banner is drawn by the server and shown by CSS on phone
 * widths (it never appears after first paint: that moved the whole page). A closed banner, or
 * Apple's own banner for the academy's own app on an iPhone, is hidden before paint by
 * `APPBAR_SCRIPT` (banner-script.ts); this effect hides it again when it was closed in another tab or
 * the pre-paint script could not run. The close button hides it and remembers that in the browser's
 * own storage (no cookie, nothing sent); focus moves to the page's content so it is not lost. A
 * browser that refuses storage simply shows it again next time.
 */
export function AppBannerEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  // Before paint: after a soft navigation the page below is drawn again from the server (without
  // the pre-paint script, which does not run on a client render), and a closed banner must not
  // show for one frame.
  useLayoutEffect(() => {
    const bar = ref.current?.closest<HTMLElement>("[data-st-appbar]");
    if (!bar) return;
    try {
      if (window.localStorage.getItem(APPBAR_KEY) === "1") bar.hidden = true;
    } catch {
      // No storage: the banner stays as drawn.
    }
  }, []);
  useEffect(() => {
    const bar = ref.current?.closest<HTMLElement>("[data-st-appbar]");
    if (!bar) return;
    const x = bar.querySelector<HTMLButtonElement>("[data-st-appbar-x]");
    const onClose = () => {
      bar.hidden = true;
      try {
        window.localStorage.setItem(APPBAR_KEY, "1");
      } catch {
        // No storage: closed for this page only.
      }
      document.getElementById("content")?.focus();
    };
    x?.addEventListener("click", onClose);
    return () => x?.removeEventListener("click", onClose);
  }, []);
  return <span hidden ref={ref} />;
}
