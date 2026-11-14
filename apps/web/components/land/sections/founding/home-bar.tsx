/**
 * The founding announcement bar for the home page, above the header. Mount it once:
 *
 *   <FoundingHomeBar locale={locale} />
 *
 * Shown while the offer is open (before the closing instant, end of 31 December 2026 UAE time,
 * and while places remain); not rendered at all once the places are taken or the date has passed
 * (no "sold out" banner replaces it). The close button hides it in that browser until the offer
 * changes. The places clause appears only when the server returns a number; the site never counts
 * down or guesses. Words: the founding page document's `foundingHero.bar`; facts: the offer and
 * the price book in code (`./offer.ts`).
 */
import type { Locale } from "@/lib/i18n/locale";

import { FoundingBarView } from "./bar";
import { foundingNow } from "./load";
import { CLOSES_AT, OFFER_KEY, offerText } from "./offer";

export async function FoundingHomeBar({ locale }: { locale: Locale }) {
  const now = await foundingNow(locale);
  if (!now || now.state !== "open") return null;
  const { bar } = now.hero;
  return (
    <FoundingBarView
      chip={bar.chip}
      closesAt={CLOSES_AT}
      dismiss={bar.dismiss}
      label={bar.label}
      link={bar.link}
      offerKey={OFFER_KEY}
      places={now.left == null ? null : offerText(bar.placesLeft, now.values, now.left)}
      text={offerText(bar.text, now.values)}
    />
  );
}
