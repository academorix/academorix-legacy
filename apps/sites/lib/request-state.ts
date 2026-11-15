import type { SiteLocale } from "@academorix/domain";
import { cache, type ReactNode } from "react";

/**
 * What one request's render shares between the layout and the not-found page. Next gives
 * `not-found.tsx` no params, so the layout (which has them) notes the visited language here, and
 * the page notes the body of a page the site still explains before it answers 404.
 * `cache` scopes the object to the request being rendered; nothing is kept between requests.
 */
export const requestState = cache(
  (): {
    locale: SiteLocale | null;
    /** A page the site still explains under its 404 (a programme taken off the website). */
    gone: ReactNode | null;
  } => ({ locale: null, gone: null }),
);
