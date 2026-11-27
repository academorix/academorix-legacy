"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/** The one sessionStorage key: the id of the open day band the visitor closed in this tab. */
export const OPENDAY_KEY = "academorix.openday.closed";

/*
 * Wires the open day band's close button. The band is drawn by the server and is fully visible
 * without script (a crawler or a browser with script off simply reads it); with script the close
 * button hides it for the rest of the visit and remembers that in the tab's own sessionStorage (no
 * cookie, nothing sent, gone when the tab closes). A browser that refuses storage closes it for
 * this page only. A band closed earlier is hidden again before paint after a soft navigation.
 * Focus moves to the page's content so it is not lost with the button.
 */
export function OpenDayEnhance({ id }: { id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const band = ref.current?.closest<HTMLElement>("[data-section]");
    if (!band) return;
    try {
      if (window.sessionStorage.getItem(OPENDAY_KEY) === id) band.hidden = true;
    } catch {
      // No storage: the band stays as drawn.
    }
  }, [id]);
  useEffect(() => {
    const band = ref.current?.closest<HTMLElement>("[data-section]");
    const x = band?.querySelector<HTMLButtonElement>("[data-st-od-x]");
    if (!band || !x) return;
    const onClose = () => {
      band.hidden = true;
      try {
        window.sessionStorage.setItem(OPENDAY_KEY, id);
      } catch {
        // No storage: closed for this page only.
      }
      document.getElementById("content")?.focus();
    };
    x.addEventListener("click", onClose);
    return () => x.removeEventListener("click", onClose);
  }, [id]);
  return <span hidden ref={ref} />;
}
