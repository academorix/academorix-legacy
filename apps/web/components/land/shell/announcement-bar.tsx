/**
 * The announcement bar above the header (PAGE-TYPES section 11), mounted once by the shell. It
 * carries the founding offer while it is open (before the closing instant, and while places
 * remain); once the places are taken or the date has passed it is not rendered at all. Words: the
 * founding page document's `foundingHero.bar`; facts: the offer and the price book in code.
 */
import type { Locale } from "@/lib/i18n/locale";

import { foundingNow } from "../sections/founding/load";
import { CLOSES_AT, OFFER_KEY, offerText } from "../sections/founding/offer";
import { AnnouncementBarView } from "./announcement-bar-client";
import { ANNOUNCEMENT_OFF_ATTR, ANNOUNCEMENT_STORAGE_KEY } from "./announcement-bar-keys";

export async function AnnouncementBar({ locale }: { locale: Locale }) {
  const now = await foundingNow(locale);
  if (!now || now.state !== "open") return null;
  const { bar } = now.hero;
  // A visitor who closed it never sees it come back: this runs before the first paint (the bar is
  // above it in the document) and the stylesheet hides the bar, so nothing shifts when it goes.
  const hideIfClosed = `try{if(window.localStorage.getItem(${JSON.stringify(
    ANNOUNCEMENT_STORAGE_KEY,
  )})===${JSON.stringify(OFFER_KEY)})document.documentElement.setAttribute(${JSON.stringify(
    ANNOUNCEMENT_OFF_ATTR,
  )},"")}catch(e){}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: hideIfClosed }} />
      <AnnouncementBarView
        closesAt={CLOSES_AT}
        dismiss={bar.dismiss}
        label={bar.label}
        link={bar.link}
        offerKey={OFFER_KEY}
        places={now.left == null ? null : offerText(bar.placesLeft, now.values, now.left)}
        tag={bar.chip}
        text={offerText(bar.text, now.values)}
      />
    </>
  );
}
