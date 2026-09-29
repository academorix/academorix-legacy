import { redirect } from "next/navigation";

import { DEFAULT_LOCALE, localePath, type Locale } from "@/lib/i18n/locale";
import { getSiteSettings } from "@/lib/marketing/content";

import { pageRoute } from "./page-route";

/**
 * `/careers`: the Careers page while `siteSettings.careersVisible` is on; otherwise a temporary
 * (307) redirect to About. The page and its content stay, so it comes back with the switch.
 */
export function careersRoute(locale: Locale = DEFAULT_LOCALE) {
  const route = pageRoute("careers", locale);
  return {
    generateMetadata: route.generateMetadata,
    async Page() {
      const settings = await getSiteSettings(locale);
      // `redirect()` from a server component answers 307 (temporary).
      if (!settings.careersVisible) redirect(localePath("/about", locale));
      return route.Page();
    },
  };
}
