import { storeAppName } from "@/src/functions/apps-store/app-page.function";
import { APPS_STORE_HOSTS } from "@/src/functions/apps-store/hosts.function.mjs";
import { copyLocale } from "@/src/functions/i18n/locale.function";
import { getPage, type AppsStoreHomeSection } from "@/src/constants/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg, renderOgCard } from "@/src/functions/marketing/og";

/**
 * An app page's share card (ACA-2605): the app's name and lede on the site's card, the store's name
 * as the eyebrow, the app's address under the wordmark. Every word is the store's page document or
 * the catalogue's; no price is drawn (the price follows the plan a reader chooses on the page).
 */
export const alt = "Academorix";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const l = copyLocale(locale);
  const doc = await getPage("page", "apps-store", l);
  const section = doc?.sections.find((s): s is AppsStoreHomeSection => s._type === "appsStoreHome");
  const words = section?.appPage.items.find((i) => i.app === id);
  const appName = storeAppName(id, l);
  if (!doc || !section || !words || appName === null) return renderDocOg(doc ?? null, l);
  return renderOgCard({
    locale: l,
    eyebrow: doc.seo.title,
    title: section.addOnNames.find((n) => n.addOn === id)?.name ?? appName,
    subtitle: words.lede,
    footnote: `${APPS_STORE_HOSTS.production}/app/${id}`,
  });
}
