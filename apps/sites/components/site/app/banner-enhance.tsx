"use client";

import { useEffect, useRef } from "react";

/*
 * Shows the app banner on a phone-width page unless it was closed on this device, or the page is
 * Safari on an iPhone with the academy's own app (Apple's banner shows there). The close button
 * hides it and remembers that in the browser's own storage (no cookie, nothing sent); focus moves
 * to the page's content so it is not lost. A browser that refuses storage simply shows it again
 * next time.
 */
const KEY = "academorix.appbar.closed";

export function AppBannerEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bar = ref.current?.closest<HTMLElement>("[data-st-appbar]");
    if (!bar) return;
    let closed = false;
    try {
      closed = window.localStorage.getItem(KEY) === "1";
    } catch {
      closed = false;
    }
    const ua = navigator.userAgent;
    const iosSafari = /iPhone|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    const phone = window.matchMedia("(max-width: 767.98px)").matches;
    if (closed || !phone || (iosSafari && bar.dataset.own === "1")) return;
    bar.hidden = false;
    const x = bar.querySelector<HTMLButtonElement>("[data-st-appbar-x]");
    const onClose = () => {
      bar.hidden = true;
      try {
        window.localStorage.setItem(KEY, "1");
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
