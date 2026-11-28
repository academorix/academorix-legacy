"use client";

import { useEffect, useRef } from "react";

/*
 * The map's "Show it on every visit" (canvas SiteMapConsent): only after that click, the yes is
 * kept on this device (local storage, never a cookie, never sent) for six months; on a later visit
 * the page opens with the interactive map (`?map=live`). "Keep the simple map", "Change" and "Back
 * to the simple map" forget it. Every read and write is guarded: blocked storage simply means the
 * question is asked again. Nothing else is stored, sent or measured.
 */

const KEY = "academorix.site.map";
/** = SITE_MAP_CHOICE_DAYS in @academorix/domain (kept inline: no domain code in the browser). */
const DAYS = 182;

function remembered(): boolean {
  try {
    const raw = window.localStorage.getItem(KEY);
    const until = raw ? Number(JSON.parse(raw)?.until) : 0;
    if (until > Date.now()) return true;
    if (raw) window.localStorage.removeItem(KEY);
  } catch {
    // storage blocked: ask again
  }
  return false;
}

export function MapChoiceEnhance() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>("[data-st-map-consent]");
    if (!root) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("map") && root.dataset.stMapConsent === "ask" && remembered()) {
      url.searchParams.set("map", "live");
      window.location.replace(url.toString());
      return;
    }
    const onPress = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-st-map-choice]");
      if (!el || !root.contains(el)) return;
      try {
        if (el.dataset.stMapChoice === "always")
          window.localStorage.setItem(
            KEY,
            JSON.stringify({ until: Date.now() + DAYS * 86_400_000 }),
          );
        else if (el.dataset.stMapChoice !== "once") window.localStorage.removeItem(KEY);
      } catch {
        // storage blocked: the choice holds for this visit only
      }
    };
    root.addEventListener("click", onPress);
    return () => root.removeEventListener("click", onPress);
  }, []);
  return <span hidden ref={ref} />;
}
