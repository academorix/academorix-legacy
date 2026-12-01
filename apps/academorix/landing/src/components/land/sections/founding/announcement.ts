/**
 * The words of the announcement bar and the pricing callout for a page: the website endpoint's
 * promotion when it answers (its tag, sentence with the placeholders already filled, link, dismiss
 * label, aria label and `dismissKey`); nothing when it answers with none; and, only when it does
 * not answer, the founding words of the page document (`foundingHero.bar` / `.callout`), so the bar
 * never disappears silently (`src/functions/website/client.function.ts` records that fallback). Server only.
 */
import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import type { PricingCurrency } from "@/src/constants/marketing/content";
import { PRICE_CURRENCIES } from "@/src/constants/marketing/prices/currency.constant";
import { priceText } from "@/src/constants/marketing/prices/money.constant";
import {
  promotionsFor,
  winningPromotion,
  type PublicPromotion,
} from "@/src/functions/website/promotions.function";

import { promotionWordsByCurrency, type BarCurrencyWords } from "../../shell/announcement-price";
import { planCardPriceTable } from "../../util/pricing-data";
import { foundingNow } from "./load";
import { OFFER, offerText, OFFER_KEY } from "./offer";

export interface BarWords {
  /** `backend`: the website endpoint's promotion. `fallback`: the founding words of the document. */
  source: "backend" | "fallback";
  tag: string;
  text: string;
  /** A places clause drawn in bold after the sentence (fallback only: a promotion carries its own). */
  places: string | null;
  link: { label: string; href: string };
  /** The region's accessible name. */
  label: string;
  dismiss: string;
  /** What a closed bar is remembered by: it changes when the promotion is revised. */
  dismissKey: string;
  /** ISO instant after which the bar is gone, or null. */
  endsAt: string | null;
  /**
   * The sentence and places clause in each currency the plan cards can show (ACA-2364: the bar
   * follows the visitor's chosen currency). `text` and `places` above are the words in AED; the
   * client picks with the cards' rule (`shell/announcement-price.ts`).
   */
  inCurrency?: Partial<Record<PricingCurrency, BarCurrencyWords>>;
}

/** What a closed fallback bar is remembered by: the offer key and the revision of its words. */
const FALLBACK_DISMISS_KEY = `${OFFER_KEY}.free`;

/** The path no page-specific promotion targets: what a page without its own promotion shows. */
export const SITEWIDE_PATH = "/page";

const barOf = (
  p: PublicPromotion,
  locale: Locale,
  inCurrency?: BarWords["inCurrency"],
): BarWords => ({
  source: "backend",
  tag: p.tag,
  text: p.text,
  places: null,
  link: { label: p.linkLabel, href: localePath(p.href, locale) },
  label: p.ariaLabel,
  dismiss: p.dismissLabel,
  dismissKey: p.dismissKey,
  endsAt: p.endsAt,
  inCurrency,
});

/**
 * The announcement bar for `path` (a site path, no language prefix) as the endpoint answers it:
 * the bar, null when it says none, or `"unavailable"` when it did not answer (nothing is
 * substituted). The browser asks this (through the shell's server action) for a page whose own
 * promotions differ from the site-wide ones.
 */
export async function announcementIfAnswered(
  path: string,
  locale: Locale,
): Promise<BarWords | null | "unavailable"> {
  // ONE read (in AED, cached 60 s): the endpoint sends the sentence in every currency the cards
  // can show, AED, SAR, USD, QAR, KWD, BHD and OMR (ACA-2488), each priced from the price book.
  const read = await promotionsFor(path, locale);
  if (read.status !== "ok") return "unavailable";
  const p = winningPromotion(read.promotions, "announcement_bar");
  if (!p) return null;
  // A backend without the per-currency sentences answered in AED only: that one is still exact.
  return barOf(
    p,
    locale,
    promotionWordsByCurrency(p.textByCurrency ?? { AED: p.text }, PRICE_CURRENCIES),
  );
}

/** The announcement bar for `path`; null = draw nothing; the founding words only when there is no answer. */
export async function announcementFor(path: string, locale: Locale): Promise<BarWords | null> {
  const answered = await announcementIfAnswered(path, locale);
  return answered === "unavailable" ? announcementFallback(locale) : answered;
}

/**
 * The founding words of the page document, while the offer is open (the bar as it was before the
 * endpoint). No end instant: the offer has no closing date and closes only when its places are
 * taken. Its dismiss key names the free offer (ACA-2135), so a visitor who closed the bar of the
 * earlier paid offer sees the new one once.
 */
export async function announcementFallback(locale: Locale): Promise<BarWords | null> {
  const [now, table] = await Promise.all([foundingNow(locale), planCardPriceTable(OFFER.plan)]);
  if (!now || now.state !== "open") return null;
  const { bar } = now.hero;
  const words = (values: Record<string, string>): BarCurrencyWords => ({
    text: offerText(bar.text, values),
    places: now.left == null ? null : offerText(bar.placesLeft, values, now.left),
  });
  // The plan's list price in each currency the cards show, from the cards' own table.
  const inCurrency: BarWords["inCurrency"] = {};
  if (table)
    for (const currency of PRICE_CURRENCIES) {
      const minor = table[currency];
      if (minor !== undefined)
        inCurrency[currency] = words({ ...now.values, list: priceText(minor, currency) });
    }
  return {
    source: "fallback",
    tag: bar.chip,
    ...words(now.values),
    link: bar.link,
    label: bar.label,
    dismiss: bar.dismiss,
    dismissKey: FALLBACK_DISMISS_KEY,
    endsAt: null,
    inCurrency,
  };
}

export interface CalloutWords {
  source: "backend" | "fallback";
  tag: string;
  /** The bold line. */
  title: string;
  /** The line under it, when the document has one. */
  body: string | null;
  places: string | null;
  link: { label: string; href: string };
  label: string;
  endsAt: string | null;
}

/** The pricing callout for `/pricing`; null = draw nothing. */
export async function calloutFor(locale: Locale): Promise<CalloutWords | null> {
  const read = await promotionsFor("/pricing", locale);
  if (read.status === "ok") {
    const p = winningPromotion(read.promotions, "pricing_callout");
    return p
      ? {
          source: "backend",
          tag: p.tag,
          title: p.text,
          body: null,
          places: null,
          link: { label: p.linkLabel, href: localePath(p.href, locale) },
          label: p.ariaLabel || p.tag,
          endsAt: p.endsAt,
        }
      : null;
  }
  const now = await foundingNow(locale);
  if (!now || now.state !== "open") return null;
  const { callout } = now.hero;
  return {
    source: "fallback",
    tag: callout.chip,
    title: offerText(callout.title, now.values),
    body: offerText(callout.body, now.values),
    places: now.left != null ? offerText(callout.placesLeft, now.values, now.left) : null,
    link: callout.link,
    label: callout.chip,
    endsAt: null,
  };
}
