"use client";

import { useEffect } from "react";

import { siteNoticeOptions } from "@/src/functions/console-notice.function";

/**
 * The DevTools warning (ACA-2865, `@academorix/console-notice`) on an academy site: production
 * builds only, once per page load, in the page's language. Every academy prints the warning only
 * (`siteNoticeOptions`: no Academorix mark, never the hiring line, which is the website's and the
 * help centre's) until the site data says which academies are branded. Its own small chunk; it never
 * blocks or throws, and draws nothing on the page.
 */
export function ConsoleNotice({ locale }: { locale: string }) {
  useEffect(() => {
    const production = process.env.NODE_ENV === "production";
    if (!production) return;
    void import("@academorix/console-notice")
      .then(({ printConsoleNotice }) => printConsoleNotice(siteNoticeOptions(locale, production)))
      .catch(() => undefined);
  }, [locale]);
  return null;
}
