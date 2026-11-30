/**
 * The announcement bar above the header (PAGE-TYPES section 11), mounted once by the shell. Its
 * words are the website endpoint's announcement bar for the page (`GET /website/public/promotions`:
 * tag, sentence with the placeholders already filled, link, dismiss label, aria label and
 * `dismissKey`); when the endpoint returns none, nothing is drawn. Only when it does not answer is
 * the founding offer's wording of the page document drawn (while the offer is open), so the bar
 * never disappears silently; that fallback is recorded (`src/functions/website/client.function.ts`). In draft mode the
 * preview bar (`../states/preview-banner.tsx`) is drawn instead.
 *
 * The shell renders once for every page and cannot know the path, so the server draws the two
 * answers every page needs (the home page, and a page with no promotion of its own) and the client
 * part picks by the visitor's path, asking for the page's own answer only on a page that is neither
 * (one cached call, `announcement-action.ts`). The pages stay static with the 60 s revalidation.
 */
import type { Locale } from "@/src/functions/i18n/locale.function";
import { getSiteSettings } from "@/src/constants/marketing/content";
import { visualEditingEnabled } from "@/src/functions/sanity/fetch.function";

import { PreviewBannerLoader } from "../states/preview-banner-loader";
import { announcementFor, SITEWIDE_PATH } from "../sections/founding/announcement";
import { AnnouncementBarView } from "./announcement-bar-client";
import { ANNOUNCEMENT_OFF_ATTR, ANNOUNCEMENT_STORAGE_KEY } from "./announcement-bar-keys";

export async function AnnouncementBar({ locale }: { locale: Locale }) {
  // While a draft is previewed the preview bar takes this place: two bars never show (board
  // LandPreviewBanner). It needs the editor's words; without them (an older dataset) the
  // announcement draws as usual.
  if (await visualEditingEnabled()) {
    const { states } = await getSiteSettings(locale);
    if (states) return <PreviewBannerLoader copy={states.preview} />;
  }
  const [home, sitewide] = await Promise.all([
    announcementFor("/", locale),
    announcementFor(SITEWIDE_PATH, locale),
  ]);
  // A visitor who closed it never sees it come back: this runs before the first paint (the bar is
  // above it in the document) and the stylesheet hides the bar, so nothing shifts when it goes.
  // It reads the key of the bar this page would show (home: the home one, elsewhere: the site-wide).
  const hideIfClosed = `try{var p=location.pathname.replace(/^\\/(ar|ru|en)(?=\\/|$)/,"").replace(/\\/$/,"")||"/";var k=p==="/"?${JSON.stringify(
    home?.dismissKey ?? null,
  )}:${JSON.stringify(
    sitewide?.dismissKey ?? null,
  )};if(k&&window.localStorage.getItem(${JSON.stringify(
    ANNOUNCEMENT_STORAGE_KEY,
  )})===k)document.documentElement.setAttribute(${JSON.stringify(ANNOUNCEMENT_OFF_ATTR)},"")}catch(e){}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: hideIfClosed }} />
      <AnnouncementBarView home={home} locale={locale} sitewide={sitewide} />
    </>
  );
}
