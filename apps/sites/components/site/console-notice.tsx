"use client";

import { useEffect } from "react";

/**
 * The DevTools warning (ACA-2865, `@academorix/console-notice`) on an academy site: production
 * builds only, once per page load, in the page's language. A branded site prints the Academorix mark
 * and the warning (never the hiring line, which is the website's and the help centre's); a
 * white-label academy (`brand` false, from the site's server data) prints the warning only. Its own
 * small chunk; it never blocks or throws, and draws nothing on the page.
 */
export function ConsoleNotice({ locale, brand }: { locale: string; brand: boolean }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    void import("@academorix/console-notice")
      .then(({ printConsoleNotice }) => printConsoleNotice({ production: true, locale, brand }))
      .catch(() => undefined);
  }, [locale, brand]);
  return null;
}
