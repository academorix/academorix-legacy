import type { SiteLocale } from "@academorix/domain";
import { cache } from "react";

/**
 * What one request's render shares between the layout and the not-found page. Next gives
 * `not-found.tsx` no params, so the layout (which has them) notes the visited language here.
 * `cache` scopes the object to the request being rendered; nothing is kept between requests.
 */
export const requestState = cache((): { locale: SiteLocale | null } => ({ locale: null }));
