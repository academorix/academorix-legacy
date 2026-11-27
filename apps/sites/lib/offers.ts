import type {
  SiteLink,
  SiteLiveItem,
  SiteLiveOffer,
  SiteLocale,
  SiteVatNote,
} from "@academorix/domain";

import { intl, siteMoney } from "./intl.ts";
import { fill, type LiveStrings } from "./words.ts";

/*
 * How the fees section writes an offer (canvas SiteOffers, SiteOffersP1 / P2). The site never works
 * a discount out: it prints the terms the API serves (`SiteLiveOffer`: a share in basis points, a
 * fixed amount in minor units, what it applies to, the last day) in the catalogue's sentences. Pure,
 * so the tests load this file directly.
 */

/** The element id a card takes, and the in-page link the announcement bar may open (`#offer-…`). */
export const offerAnchor = (key: string): string =>
  `offer-${key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")}`;

/** "10%" or "7.5%" from basis points, in the visited language's digits. */
export const percentText = (bps: number, locale: SiteLocale): string =>
  new Intl.NumberFormat(intl(locale), { style: "percent", maximumFractionDigits: 2 }).format(
    bps / 10000,
  );

/** "30 November" from a day `YYYY-MM-DD` (the academy's calendar day: no zone shifts it). */
export const dayText = (day: string, locale: SiteLocale): string =>
  new Intl.DateTimeFormat(intl(locale), { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** Whether the offer's last day is before `today` (`YYYY-MM-DD`, the academy's zone). */
export const offerHasEnded = (o: Pick<SiteLiveOffer, "endsOn">, today: string): boolean =>
  !!o.endsOn && o.endsOn < today;

/** The offers a visitor sees: the ones on now, and the ones that ended recently (when served). */
export function splitOffers(
  items: readonly SiteLiveItem[],
  today: string,
): { live: SiteLiveItem[]; ended: SiteLiveItem[] } {
  const live: SiteLiveItem[] = [];
  const ended: SiteLiveItem[] = [];
  for (const it of items) {
    const o = it.offer;
    if (!o) continue;
    if (offerHasEnded(o, today)) ended.push(it);
    else if (o.state === "live") live.push(it);
  }
  return { live, ended };
}

/** "Learn to swim and Boys football, U10": the language's own list. */
export const listText = (names: readonly string[], locale: SiteLocale): string =>
  new Intl.ListFormat(intl(locale), { style: "long", type: "conjunction" }).format(names);

/** What an offer takes off, as words: "10%" or "AED 100.00". */
export function discountText(o: SiteLiveOffer, locale: SiteLocale): string {
  const d = o.discount;
  if (!d) return "";
  return d.kind === "percent"
    ? percentText(d.value, locale)
    : siteMoney({ amountMinor: d.value, currency: d.currency ?? "AED" });
}

/**
 * The terms of an offer as one sentence, or "" when the record carries nothing to say. `names` are
 * the public names of the groups it covers (programmes) or the camps it names.
 */
export function offerLine(
  o: SiteLiveOffer,
  w: LiveStrings,
  locale: SiteLocale,
  opts: { ended: boolean; names: readonly string[] },
): string {
  if (o.type === "sibling" && o.siblings) {
    const { secondChildBps: second, thirdPlusBps: third } = o.siblings;
    if (second > 0 && second === third)
      return fill(w.offerSiblings, { percent: percentText(second, locale) }, locale);
    if (second > 0 && third > 0)
      return fill(
        w.offerSiblingsTiers,
        {
          second: percentText(second, locale),
          third: percentText(third, locale),
        },
        locale,
      );
    if (second > 0)
      return fill(w.offerSecondOnly, { percent: percentText(second, locale) }, locale);
    if (third > 0) return fill(w.offerSiblings, { percent: percentText(third, locale) }, locale);
    return "";
  }
  const camp = o.appliesTo.camps.length === 1 ? o.appliesTo.camps[0] : null;
  if (camp) {
    const vars = {
      after: siteMoney({ amountMinor: camp.afterMinor, currency: camp.currency }),
      list: siteMoney({ amountMinor: camp.listMinor, currency: camp.currency }),
      date: o.endsOn ? dayText(o.endsOn, locale) : "",
    };
    const text = o.endsOn
      ? opts.ended
        ? w.offerCampPaid
        : w.offerCampPays
      : opts.ended
        ? w.offerCampPaidNoDate
        : w.offerCampPaysNoDate;
    return fill(text, vars, locale);
  }
  const discount = discountText(o, locale);
  if (!discount) return "";
  return opts.names.length
    ? fill(w.offerSaveOn, { discount, names: listText(opts.names, locale) }, locale)
    : fill(w.offerSave, { discount }, locale);
}

/** The VAT note beside the prices, from the academy's tax setting: "" when none was chosen. */
export function vatLine(vat: SiteVatNote | null | undefined, w: LiveStrings, locale: SiteLocale) {
  if (!vat) return "";
  return vat.note === "included"
    ? fill(w.vatIncluded, { rate: percentText(vat.rateBps, locale) }, locale)
    : w.vatNone;
}

/**
 * The announcement's link, pointing at its offer's card when the API names one (`offer`: a key,
 * sent only while the offer is on the site) and the link is a page of this site without an anchor.
 */
export function announcementLink(
  link: SiteLink | null,
  offer: string | undefined,
): SiteLink | null {
  if (!link || !offer || !link.href.startsWith("/") || link.href.includes("#")) return link;
  return { ...link, href: `${link.href}#${offerAnchor(offer)}` };
}
