import { redirect } from "next/navigation";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import { getSiteSettings } from "@/src/constants/marketing/content";

import { pageRoute } from "../page-route";

type Params = { params: Promise<{ locale: string }> };

/**
 * `/careers`: the Careers page while `siteSettings.careersVisible` is on; otherwise a temporary
 * (307) redirect to About. The page and its content stay, so it comes back with the switch.
 */
export function careersRoute() {
  const route = pageRoute("careers");
  return {
    generateMetadata: route.generateMetadata,
    async Page({ params }: Params) {
      const { locale } = await params;
      const settings = await getSiteSettings(locale as Locale);
      // `redirect()` from a server component answers 307 (temporary).
      if (!settings.careersVisible) redirect(localePath("/about", locale as Locale));
      return route.Page({ params });
    },
  };
}
