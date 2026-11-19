import type {
  SiteContactSection,
  SiteDocument,
  SiteEventItem,
  SiteLiveData,
  SiteLocale,
  SiteText,
} from "@academorix/domain";

/*
 * schema.org JSON-LD for an academy site (row 11.4). Type-only imports, so
 * scripts/site-ld.test.mjs loads this file directly. Only published, public site content:
 *
 *   home page       SportsOrganization, plus a SportsActivityLocation (a LocalBusiness) when the
 *                   first contact section has a street address; the sports, the age range and the
 *                   pin ride along when the live data has them (`academyFacts`), never guessed.
 *                   No opening hours: the live data has none (a programme's slots are its
 *                   schedule, not when the venue is open), so none are written
 *   other pages     BreadcrumbList from the home page to the page
 *   events section  one SportsEvent per upcoming session, camp or trial, with its pin and age
 *                   range when the live data carries them (`eventsWithFacts`)
 *
 * No WebSite / SearchAction: an academy site has no search endpoint (add it with one).
 */

const CONTEXT = "https://schema.org";

const text = (t: SiteText | undefined, locale: SiteLocale, fallback: SiteLocale): string =>
  t?.[locale]?.trim() || t?.[fallback]?.trim() || ""; // = siteText, without the domain import

const https = (u: unknown): u is string =>
  typeof u === "string" && /^https:\/\/[^\s<>"']+$/.test(u);

/** The organization node's id: one per site, the same in every language. */
export const organizationId = (origin: string): string => `${origin}/#organization`;

/** A PostalAddress, or null without a street address (the one part search engines require). */
function postalAddress(
  a: {
    address?: SiteText;
    city?: SiteText;
    region?: SiteText;
    postalCode?: string | null;
    country?: string | null;
  },
  locale: SiteLocale,
  fallback: SiteLocale,
) {
  const street = text(a.address, locale, fallback);
  if (!street) return null;
  const city = text(a.city, locale, fallback);
  const region = text(a.region, locale, fallback);
  return {
    "@type": "PostalAddress",
    streetAddress: street,
    ...(city ? { addressLocality: city } : {}),
    ...(region ? { addressRegion: region } : {}),
    ...(a.postalCode ? { postalCode: a.postalCode } : {}),
    ...(a.country ? { addressCountry: a.country } : {}),
  };
}

export interface LatLng {
  lat: number;
  lng: number;
}

/** schema.org GeoCoordinates, or null for anything that is not a real pin (0, 0 is "unset"). */
function geoCoordinates(p: LatLng | null | undefined) {
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
  if (Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180 || (p.lat === 0 && p.lng === 0)) return null;
  return { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng };
}

export interface AgeRange {
  min?: number | null;
  max?: number | null;
}

const isAge = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/** "5-12", "5-" (and up), "-12" (up to), or null without an age; the form schema.org shows. */
export function typicalAgeRange(ages: AgeRange | null | undefined): string | null {
  const min = isAge(ages?.min) ? ages.min : null;
  const max = isAge(ages?.max) ? ages.max : null;
  if (min === null && max === null) return null;
  return `${min ?? ""}-${max ?? ""}`;
}

/** A PeopleAudience from the age range (the ages the academy publishes), or null. */
function audience(ages: AgeRange | null | undefined) {
  const min = isAge(ages?.min) ? ages.min : null;
  const max = isAge(ages?.max) ? ages.max : null;
  if (min === null && max === null) return null;
  return {
    "@type": "PeopleAudience",
    ...(min !== null ? { suggestedMinAge: min } : {}),
    ...(max !== null ? { suggestedMaxAge: max } : {}),
  };
}

/** A sport key from the registry as a word (`track_and_field` → "track and field"). */
const sportWord = (key: string): string => key.replace(/[_-]+/g, " ").trim();

/**
 * What the academy's public live data says beyond its address: its sports, the ages its
 * programmes cover, and, only when it has a single branch, that branch's pin (with several
 * branches there is no one place to attach it to). An age range is stated only when every
 * programme that names an age bounds it on that side: one open-ended programme ("from 18") means
 * no upper limit is claimed, one capped programme ("up to 12") means no lower one. Absent facts
 * stay absent. A programme that names no age at all is not counted (its ages are unknown, not
 * "all ages"), so the stated range covers the programmes that publish one.
 */
export interface AcademyFacts {
  sports: string[];
  ages: AgeRange | null;
  geo: LatLng | null;
  /** The pin's branch's own address, to check it is the place the contact section names. */
  geoAddress?: SiteText | null;
}

/** Two addresses written the same in some language (case, spacing ignored). */
function sameAddress(a: SiteText | null | undefined, b: SiteText | null | undefined): boolean {
  return Object.entries(a ?? {}).some(
    ([l, v]) =>
      typeof v === "string" &&
      !!v.trim() &&
      v.trim().replace(/\s+/g, " ").toLowerCase() ===
        (b?.[l as SiteLocale] ?? "").trim().replace(/\s+/g, " ").toLowerCase(),
  );
}

export function academyFacts(
  live: Pick<SiteLiveData, "sections"> | null | undefined,
): AcademyFacts {
  const sports: string[] = [];
  let min: number | null = null;
  let max: number | null = null;
  let openMin = false;
  let openMax = false;
  const pins = new Map<string, { geo: LatLng | null; address: SiteText | null }>();
  for (const section of live?.sections ?? []) {
    if (section.kind !== "branches" && section.kind !== "programmes") continue;
    for (const item of section.items) {
      for (const s of item.sports ?? []) {
        const word = typeof s === "string" ? sportWord(s) : "";
        if (word && !sports.includes(word)) sports.push(word);
      }
      if (section.kind === "branches")
        pins.set(item.key, { geo: item.location ?? null, address: item.address ?? null });
      else {
        const lo = isAge(item.minAge) ? item.minAge : null;
        const hi = isAge(item.maxAge) ? item.maxAge : null;
        if (lo === null && hi === null) continue;
        if (lo === null) openMin = true;
        else min = min === null ? lo : Math.min(min, lo);
        if (hi === null) openMax = true;
        else max = max === null ? hi : Math.max(max, hi);
      }
    }
  }
  const lower = openMin ? null : min;
  const upper = openMax ? null : max;
  const pin = pins.size === 1 ? [...pins.values()][0]! : null;
  return {
    sports,
    ages: lower === null && upper === null ? null : { min: lower, max: upper },
    geo: pin?.geo ?? null,
    ...(pin?.address ? { geoAddress: pin.address } : {}),
  };
}

/**
 * The events with the pin and ages the live data carries for them. An event is a free-standing
 * item of the document, so it is matched only on what both sides state exactly: its address
 * equals one branch's address in some language (and only one branch does), giving that branch's
 * pin; a trial event whose start and end equal one live trial's gives that trial's ages. No match,
 * no field.
 */
export function eventsWithFacts(
  events: readonly SiteEventItem[],
  live: Pick<SiteLiveData, "sections"> | null | undefined,
): EventWithFacts[] {
  const sections = live?.sections ?? [];
  const branches = sections.filter((s) => s.kind === "branches").flatMap((s) => s.items);
  const trials = sections.filter((s) => s.kind === "trials").flatMap((s) => s.items);
  const same = sameAddress;
  return events.map((e) => {
    const at = branches.filter((b) => same(e.address, b.address));
    const trial =
      e.type === "trial"
        ? trials.filter((t) => t.startsAt === e.startsAt && t.endsAt === e.endsAt)
        : [];
    return {
      ...e,
      ...(at.length === 1 && at[0]!.location ? { geo: at[0]!.location } : {}),
      ...(trial.length === 1 ? { ages: { min: trial[0]!.minAge, max: trial[0]!.maxAge } } : {}),
    };
  });
}

/**
 * The academy as a SportsOrganization and, when it publishes a street address, the place it
 * trains at as a SportsActivityLocation (a LocalBusiness subtype). Details come from the first
 * contact section; anything the academy left out is left out here, never empty. `facts` adds the
 * sports and age range to the organization and the pin to the location.
 */
export function academyLd(o: {
  facts?: AcademyFacts | null;
  name: string;
  /** Already checked https (`httpsUrl`). */
  logo: string | null;
  /** `https://<host>`, no trailing slash. */
  origin: string;
  /** The home page in the visited language. */
  url: string;
  site: SiteDocument;
  locale: SiteLocale;
}) {
  const fallback = o.site.defaultLocale;
  const contact = o.site.pages
    .flatMap((p) => p.sections)
    .find((s): s is SiteContactSection => s.kind === "contact");
  const description = text(o.site.seo.description, o.locale, fallback);
  const address = contact ? postalAddress(contact, o.locale, fallback) : null;
  const sameAs = (contact?.social ?? []).filter(https);
  const id = organizationId(o.origin);
  const locationId = `${o.origin}/#location`;
  const shared = {
    ...(contact?.email ? { email: contact.email } : {}),
    ...(contact?.phone ? { telephone: contact.phone } : {}),
    ...(address ? { address } : {}),
  };
  const sports = o.facts?.sports ?? [];
  const people = audience(o.facts?.ages);
  // The pin belongs to the place the contact section names: when both the branch and the contact
  // state an address and they differ, the pin is left out rather than put on the wrong place.
  const elsewhere =
    !!o.facts?.geoAddress &&
    !!contact?.address &&
    !sameAddress(o.facts.geoAddress, contact.address);
  const geo = elsewhere ? null : geoCoordinates(o.facts?.geo);
  const organization = {
    "@context": CONTEXT,
    "@type": "SportsOrganization",
    "@id": id,
    name: o.name,
    url: o.url,
    ...(o.logo ? { logo: o.logo } : {}),
    ...(description ? { description } : {}),
    ...(sports.length ? { sport: sports } : {}),
    ...(people ? { audience: people } : {}),
    ...shared,
    ...(sameAs.length ? { sameAs } : {}),
    ...(address ? { location: { "@id": locationId } } : {}),
  };
  if (!address) return [organization];
  return [
    organization,
    {
      "@context": CONTEXT,
      "@type": "SportsActivityLocation",
      "@id": locationId,
      name: o.name,
      url: o.url,
      ...(o.logo ? { image: o.logo } : {}),
      ...shared,
      ...(geo ? { geo } : {}),
      parentOrganization: { "@id": id },
    },
  ];
}

/** BreadcrumbList; `items` run from the home page to the current page, positions are 1-based. */
export function breadcrumbLd(items: { name: string; url: string }[]) {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/**
 * The trail to `path` for `breadcrumbLd`: the home page, every ancestor path that is a page of
 * the site, then the page itself. Empty for the home page (a one-step trail says nothing).
 */
export function pageTrail(o: {
  site: SiteDocument;
  path: string;
  locale: SiteLocale;
  /** Absolute URL of a site path in the visited language. */
  abs: (path: string) => string;
  /** The home crumb's name when the home page has no title in either language. */
  home: string;
}): { name: string; url: string }[] {
  if (o.path === "/") return [];
  const fallback = o.site.defaultLocale;
  const segments = o.path.split("/").filter(Boolean);
  const paths = ["/", ...segments.map((_, i) => `/${segments.slice(0, i + 1).join("/")}`)];
  return paths.flatMap((p) => {
    const page = o.site.pages.find((x) => x.path === p);
    if (!page) return [];
    const name = text(page.title, o.locale, fallback) || (p === "/" ? o.home : p);
    return [{ name, url: o.abs(p) }];
  });
}

/** Minor units per major unit as a power of ten (= currencyExponent in @academorix/domain). */
const exponent = (currency: string): number =>
  ["BHD", "KWD", "OMR", "JOD"].includes(currency) ? 3 : 2;

/** A decimal price string from integer minor units: 15000 AED → "150", 50 USD → "0.50". */
export function ldPrice(amountMinor: number, currency: string): string {
  const exp = exponent(currency);
  const unit = 10 ** exp;
  const whole = Math.trunc(amountMinor / unit);
  const rest = amountMinor % unit;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(exp, "0")}`;
}

/** An event with what the live data adds to it: the venue's pin and the ages it is for. */
export type EventWithFacts = SiteEventItem & { geo?: LatLng | null; ages?: AgeRange | null };

/**
 * One SportsEvent per event (name, dates, status, place with a PostalAddress, the academy as
 * organizer, an Offer when the academy published a price). Times are the venue's local time, as
 * the academy wrote them. Nothing here names a person.
 */
export function eventsLd(o: {
  events: readonly EventWithFacts[];
  organizer: { name: string; origin: string; url: string };
  /** The page listing the events, in the visited language. */
  pageUrl: string;
  /** Absolute URL of a site path in the visited language. */
  abs: (path: string) => string;
  locale: SiteLocale;
  fallback: SiteLocale;
}) {
  return o.events.flatMap((e) => {
    const name = text(e.title, o.locale, o.fallback);
    const venue = text(e.venue, o.locale, o.fallback);
    const address = postalAddress(e, o.locale, o.fallback);
    // Incomplete in every language the site has: no node, rather than one search engines reject.
    if (!name || !venue || !address) return [];
    const description = text(e.description, o.locale, o.fallback);
    const geo = geoCoordinates(e.geo);
    const ages = typicalAgeRange(e.ages);
    const booking = e.bookingUrl?.startsWith("/")
      ? o.abs(e.bookingUrl)
      : https(e.bookingUrl)
        ? e.bookingUrl
        : o.pageUrl;
    return [
      {
        "@context": CONTEXT,
        "@type": "SportsEvent",
        name,
        ...(description ? { description } : {}),
        startDate: e.startsAt,
        endDate: e.endsAt,
        eventStatus: `${CONTEXT}/${e.cancelled ? "EventCancelled" : "EventScheduled"}`,
        eventAttendanceMode: `${CONTEXT}/OfflineEventAttendanceMode`,
        ...(ages ? { typicalAgeRange: ages } : {}),
        location: { "@type": "Place", name: venue, address, ...(geo ? { geo } : {}) },
        organizer: {
          "@type": "SportsOrganization",
          "@id": organizationId(o.organizer.origin),
          name: o.organizer.name,
          url: o.organizer.url,
        },
        url: booking,
        ...(e.price
          ? {
              offers: {
                "@type": "Offer",
                url: booking,
                price: ldPrice(e.price.amountMinor, e.price.currency),
                priceCurrency: e.price.currency,
                availability: `${CONTEXT}/${e.cancelled ? "SoldOut" : "InStock"}`,
              },
            }
          : {}),
      },
    ];
  });
}

/** JSON for an inline ld+json script: `<` escaped so content can never close the tag. */
export const ldJson = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");
