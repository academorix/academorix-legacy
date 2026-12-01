import { permanentRedirect } from "next/navigation";

import { isLocale, localePath } from "@/src/functions/i18n/locale.function";

/** The family page moved to `/solutions/families`; keep old links working (308), in the visitor's language. */
export default async function FamiliesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  permanentRedirect(localePath("/solutions/families", isLocale(locale) ? locale : "en"));
}
