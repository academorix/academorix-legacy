/**
 * Reads the founding offer's words for parts drawn outside `/founding` (the home bar, the pricing
 * callout): the founding page document's `foundingHero` section holds them, so one document holds
 * every founding word and its translations.
 */
import type { Locale } from "@/src/functions/i18n/locale.function";
import { getPage, type FoundingHeroSection } from "@/src/constants/marketing/content";

import { foundingPlacesLeft, offerState, offerValuesNow, type OfferState } from "./offer";

export interface FoundingNow {
  hero: FoundingHeroSection;
  state: OfferState;
  /** Places left as the server counts them, or null when it cannot be read. */
  left: number | null;
  values: Record<string, string>;
}

/** The founding hero section and the offer's state now, or null when the page has no offer. */
export async function foundingNow(locale: Locale): Promise<FoundingNow | null> {
  const [doc, left, values] = await Promise.all([
    getPage("page", "founding", locale),
    foundingPlacesLeft(),
    offerValuesNow(locale),
  ]);
  const hero = doc?.sections.find((s): s is FoundingHeroSection => s._type === "foundingHero");
  if (!hero) return null;
  return {
    hero,
    left,
    state: offerState(hero.placesTaken, left),
    values,
  };
}
