/**
 * The founding announcement bar for the home page. Mount it once:
 *
 *   <FoundingHomeBar locale={locale} />
 *
 * Words: the website endpoint's announcement bar for `/` (tag, sentence with the placeholders
 * already filled, link, dismiss label, aria label and `dismissKey`); none returned, nothing is
 * drawn. Only when the endpoint does not answer: the founding page document's `foundingHero.bar`
 * while the offer is open, so the bar never disappears silently (`./announcement.ts`). The close
 * button hides it in that browser until the promotion is revised (its `dismissKey` changes).
 */
import type { Locale } from "@/src/functions/i18n/locale.function";

import { announcementFor } from "./announcement";
import { FoundingBarView } from "./bar";

export async function FoundingHomeBar({ locale }: { locale: Locale }) {
  const bar = await announcementFor("/", locale);
  if (!bar) return null;
  return (
    <FoundingBarView
      chip={bar.tag}
      closesAt={bar.endsAt}
      dismiss={bar.dismiss}
      label={bar.label}
      link={bar.link}
      offerKey={bar.dismissKey}
      places={bar.places}
      text={bar.text}
    />
  );
}
