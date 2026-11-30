"use client";

import { useEffect } from "react";

/**
 * The DevTools warning (ACA-2865, `@academorix/console-notice`) with the help centre's hiring line:
 * production builds only, once per page load, in the page's language. Its own small chunk; it never
 * blocks or throws, and draws nothing on the page.
 */
export function ConsoleNotice({ locale }: { locale: string }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    void import("@academorix/console-notice")
      .then(({ printConsoleNotice }) =>
        printConsoleNotice({ production: true, locale, hiring: true }),
      )
      .catch(() => undefined);
  }, [locale]);
  return null;
}
