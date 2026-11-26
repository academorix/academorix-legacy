import type {
  SiteAvailability,
  SiteCadence,
  SiteContactSection,
  SiteDocument,
  SiteEventItem,
  SiteLiveItem,
  SiteLocale,
  SiteText,
  SiteWeeklySlot,
} from "@academorix/domain";

/*
 * schema.org JSON-LD for an academy site (row 11.4). Type-only imports, so
 * scripts/site-ld.test.mjs loads this file directly. Only published, public site content:
 *
 *   home page       SportsOrganization, plus a SportsActivityLocation (a LocalBusiness) when the
 *                   first contact section has a street address (with a map link, `hasMap`)
 *   other pages     BreadcrumbList from the home page to the page
 *   events section  one SportsEvent per upcoming session, camp or trial
 *   programmes      one Course per chosen programme: ages, weekly sessions, fee (SEO-T16)
 *   trials          one SportsEvent per chosen trial still to come, times with the zone's offset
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

/**
 * A map search for a published address (street, city, region, postal code, country, in the
 * visited language), as the location's `hasMap` (SEO-T08). Built only from what the academy
 * published on its contact section; null without a street address. The Google Maps universal
 * search URL: it opens the maps app on a phone and the web map elsewhere.
 */
export function mapLink(address: ReturnType<typeof postalAddress>): string | null {
  if (!address) return null;
  const query = [
    address.streetAddress,
    address.addressLocality,
    address.addressRegion,
    address.postalCode,
    address.addressCountry,
  ]
    .filter((part): part is string => typeof part === "string" && !!part.trim())
    .join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * The academy as a SportsOrganization and, when it publishes a street address, the place it
 * trains at as a SportsActivityLocation (a LocalBusiness subtype). Details come from the first
 * contact section; anything the academy left out is left out here, never empty.
 */
export function academyLd(o: {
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
  const organization = {
    "@context": CONTEXT,
    "@type": "SportsOrganization",
    "@id": id,
    name: o.name,
    url: o.url,
    ...(o.logo ? { logo: o.logo } : {}),
    ...(description ? { description } : {}),
    ...shared,
    ...(sameAs.length ? { sameAs } : {}),
    ...(address ? { location: { "@id": locationId } } : {}),
  };
  if (!address) return [organization];
  const map = mapLink(address);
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
      ...(map ? { hasMap: map } : {}),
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

/**
 * One SportsEvent per event (name, dates, status, place with a PostalAddress, the academy as
 * organizer, an Offer when the academy published a price). Times are the venue's local time, as
 * the academy wrote them. Nothing here names a person.
 */
export function eventsLd(o: {
  events: readonly SiteEventItem[];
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
        location: { "@type": "Place", name: venue, address },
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

// --- live sections (SEO-T16): programmes as Course, trials as SportsEvent ----------------------
//
// Built from the public live payload (`GET /sites/data`): the academy's own words for names and
// places, the owning services' numbers, times, prices and enums for the rest. Never a person,
// never a count of children. A node only when complete (review F13).

/** A link the academy typed, as an absolute URL: a site path, an https URL, else `otherwise`. */
export function linkUrl(
  href: string | null | undefined,
  abs: (path: string) => string,
  otherwise: string,
): string {
  if (href?.startsWith("/") && !href.startsWith("//")) return abs(href);
  return https(href) ? href : otherwise;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The zone's offset from UTC in minutes at an instant; null for a zone the runtime doesn't know. */
function offsetMinutes(ms: number, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(ms));
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const local = Date.UTC(
      n("year"),
      n("month") - 1,
      n("day"),
      n("hour"),
      n("minute"),
      n("second"),
    );
    return Math.round((local - Math.floor(ms / 1000) * 1000) / 60_000);
  } catch {
    return null;
  }
}

/**
 * A venue wall-clock time (`YYYY-MM-DDTHH:mm` in `timeZone`) as an ISO 8601 date-time with the
 * zone's offset ("2026-11-20T17:00:00+04:00") and its instant; null when either is unreadable.
 * Search engines read a time without an offset as UTC, so the offset is always written.
 */
export function zonedDateTime(
  wall: string | null | undefined,
  timeZone: string,
): { iso: string; at: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wall ?? "");
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const first = offsetMinutes(asUtc, timeZone);
  if (first === null) return null;
  // Once more at the corrected instant, so a time just after a DST change gets the new offset.
  const offset = offsetMinutes(asUtc - first * 60_000, timeZone) ?? first;
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return {
    iso: `${wall}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`,
    at: asUtc - offset * 60_000,
  };
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const minutesOf = (hhmm: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** "PT1H30M" between two `HH:mm` times of one day; null when unreadable or not after. */
function duration(start: string, end: string): string | null {
  const a = minutesOf(start);
  const b = minutesOf(end);
  if (a === null || b === null || b <= a) return null;
  const h = Math.floor((b - a) / 60);
  const m = (b - a) % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
}

/**
 * One CourseInstance per distinct session time (start and end), the weekdays it runs on as a
 * weekly Schedule in the academy's zone. Onsite: an academy trains in person.
 */
function courseInstances(slots: readonly SiteWeeklySlot[], timeZone: string) {
  const groups = new Map<string, { start: string; end: string; days: Set<number> }>();
  for (const s of slots) {
    if (!Number.isInteger(s.weekday) || s.weekday < 0 || s.weekday > 6) continue;
    const length = duration(s.start, s.end);
    if (!length) continue;
    const key = `${s.start}-${s.end}`;
    const g = groups.get(key) ?? { start: s.start, end: s.end, days: new Set<number>() };
    g.days.add(s.weekday);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((g) => ({
      "@type": "CourseInstance",
      courseMode: "Onsite",
      courseSchedule: {
        "@type": "Schedule",
        repeatFrequency: "P1W",
        byDay: [...g.days].sort((a, b) => a - b).map((d) => `${CONTEXT}/${DAYS[d]}`),
        startTime: g.start,
        endTime: g.end,
        duration: duration(g.start, g.end),
        scheduleTimezone: timeZone,
      },
    }));
}

const AVAILABILITY: Record<SiteAvailability, string> = {
  open: "InStock",
  few: "LimitedAvailability",
  full: "SoldOut",
};

/** The fee's period as a billing duration; a term has no fixed length, so none. */
const BILLING: Record<SiteCadence, string | null> = { monthly: "P1M", termly: null, annual: "P1Y" };

/**
 * A Course per programme the academy chose to show, with a description (none without: thin): the
 * academy as provider, the ages it is for, its weekly sessions from the real schedule, and its fee
 * as an Offer when the academy shows fees (with how full it is, only for groups the API already
 * judged large enough to say so).
 */
export function programmesLd(o: {
  items: readonly SiteLiveItem[];
  timeZone: string;
  provider: { name: string; origin: string; url: string };
  /** The page listing the programmes, in the visited language. */
  pageUrl: string;
  /** Where "Register" goes, as the academy typed it (a site path or https), or none. */
  register: string | null | undefined;
  abs: (path: string) => string;
  locale: SiteLocale;
  fallback: SiteLocale;
}) {
  const url = linkUrl(o.register, o.abs, o.pageUrl);
  return o.items.flatMap((i) => {
    const name = text(i.label, o.locale, o.fallback);
    const description = text(i.description ?? undefined, o.locale, o.fallback);
    if (!name || !description) return [];
    const min = typeof i.minAge === "number" && i.minAge >= 0 ? i.minAge : null;
    const max = typeof i.maxAge === "number" && i.maxAge >= 0 ? i.maxAge : null;
    const instances = courseInstances(i.slots ?? [], o.timeZone);
    const fee =
      i.fee && Number.isInteger(i.fee.amountMinor) && i.fee.amountMinor >= 0 && i.fee.currency
        ? i.fee
        : null;
    const price = fee ? ldPrice(fee.amountMinor, fee.currency) : null;
    const billing = fee?.cadence ? BILLING[fee.cadence] : null;
    return [
      {
        "@context": CONTEXT,
        "@type": "Course",
        name,
        description,
        url: o.pageUrl,
        provider: {
          "@type": "SportsOrganization",
          "@id": organizationId(o.provider.origin),
          name: o.provider.name,
          url: o.provider.url,
        },
        ...(min !== null || max !== null
          ? {
              audience: {
                "@type": "PeopleAudience",
                ...(min !== null ? { suggestedMinAge: min } : {}),
                ...(max !== null ? { suggestedMaxAge: max } : {}),
              },
            }
          : {}),
        ...(instances.length ? { hasCourseInstance: instances } : {}),
        ...(fee && price
          ? {
              offers: {
                "@type": "Offer",
                category: fee.amountMinor === 0 ? "Free" : "Paid",
                url,
                price,
                priceCurrency: fee.currency,
                ...(i.availability
                  ? { availability: `${CONTEXT}/${AVAILABILITY[i.availability]}` }
                  : {}),
                ...(billing
                  ? {
                      priceSpecification: {
                        "@type": "UnitPriceSpecification",
                        price,
                        priceCurrency: fee.currency,
                        billingDuration: billing,
                      },
                    }
                  : {}),
              },
            }
          : {}),
      },
    ];
  });
}

/**
 * A SportsEvent per trial the academy chose to show that is still to come: its public name, the
 * real start and end from the schedule (with the zone's offset), where in the academy's words,
 * the academy as organizer, and the booking link while it can be booked. No price: a trial's fee
 * isn't in the public payload, so no Offer is claimed.
 */
export function trialsLd(o: {
  items: readonly SiteLiveItem[];
  timeZone: string;
  organizer: { name: string; origin: string; url: string };
  /** The page listing the trials, in the visited language. */
  pageUrl: string;
  /** Where "Book a place" goes, as the academy typed it (a site path or https), or none. */
  booking: string | null | undefined;
  abs: (path: string) => string;
  locale: SiteLocale;
  fallback: SiteLocale;
  now: Date;
}) {
  return o.items.flatMap((i) => {
    const name = text(i.label, o.locale, o.fallback);
    const place = text(i.place ?? undefined, o.locale, o.fallback);
    const start = zonedDateTime(i.startsAt, o.timeZone);
    const end = zonedDateTime(i.endsAt, o.timeZone);
    // Incomplete, past, or ending before it starts: no node, rather than one search engines reject.
    if (!name || !place || !start || !end || end.at <= start.at) return [];
    if (end.at <= o.now.getTime()) return [];
    const description = text(i.description ?? undefined, o.locale, o.fallback);
    const url = i.bookable ? linkUrl(o.booking, o.abs, o.pageUrl) : o.pageUrl;
    return [
      {
        "@context": CONTEXT,
        "@type": "SportsEvent",
        name,
        ...(description ? { description } : {}),
        startDate: start.iso,
        endDate: end.iso,
        eventStatus: `${CONTEXT}/EventScheduled`,
        eventAttendanceMode: `${CONTEXT}/OfflineEventAttendanceMode`,
        location: { "@type": "Place", name: place, address: place },
        organizer: {
          "@type": "SportsOrganization",
          "@id": organizationId(o.organizer.origin),
          name: o.organizer.name,
          url: o.organizer.url,
        },
        url,
      },
    ];
  });
}

/** JSON for an inline ld+json script: `<` escaped so content can never close the tag. */
export const ldJson = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");
