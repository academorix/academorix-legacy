import type {
  SiteContactSection,
  SiteDocument,
  SiteEventItem,
  SiteLiveData,
  SiteLiveItem,
  SiteLocale,
  SiteText,
} from "@academorix/domain";

/*
 * schema.org JSON-LD for an academy site (row 11.4). Type-only imports, so
 * scripts/__tests__/site-ld.test.mjs loads this file directly. Only published, public site content:
 *
 *   home page       SportsOrganization, plus a SportsActivityLocation (a LocalBusiness) when the
 *                   first contact section has a street address; the sports, the age range and the
 *                   pin ride along when the live data has them (`academyFacts`), never guessed.
 *                   No opening hours: the live data has none (a programme's slots are its
 *                   schedule, not when the venue is open), so none are written
 *   other pages     BreadcrumbList from the home page to the page
 *   events section  one SportsEvent per upcoming session, camp or trial, with its pin and age
 *                   range when the live data carries them (`eventsWithFacts`)
 *   programmes      one Course per live programme (`coursesLd`): its weekly schedule as a
 *                   CourseInstance, its ages, its branch as the place; no price, no person
 *   trials          one SportsEvent per upcoming trial session the live data dates
 *                   (`trialEventsLd`); a trial with no date emits nothing, weekly slots are never
 *                   turned into dates
 *
 *   home page       also a WebSite with a SearchAction (ACA-2482) on a redesigned site whose
 *                   generated search page answers `/search?q=` (`websiteLd`; the route leaves it
 *                   out when the academy wrote its own page at `/search`, or on a classic site,
 *                   which has no search page)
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
  /**
   * Whether the sport registry knows a key. The page passes the registry's own list, so a key it
   * doesn't know is left out of the JSON-LD as it is left off the page (`sportNames`), never shown
   * raw. Kept a parameter so this file stays type-only for scripts/__tests__/site-ld.test.mjs.
   */
  knows: (key: string) => boolean = () => true,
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
        const word = typeof s === "string" && knows(s) ? sportWord(s) : "";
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
      ...(geo ? { geo } : {}),
      ...(map ? { hasMap: map } : {}),
      parentOrganization: { "@id": id },
    },
  ];
}

/** The WebSite node's id: one per site, the same in every language. */
export const websiteId = (origin: string): string => `${origin}/#website`;

/** The query parameter of the site's search page (`/search?q=`, components/site/generated/search.tsx). */
export const SEARCH_PARAM = "q";

/**
 * The academy site as a WebSite (ACA-2482), published by the academy's organization node, with a
 * SearchAction whose target is the site's own search page in the visited language
 * (`<searchUrl>?q={search_term_string}`). Only https URLs: anything else leaves the node out.
 */
export function websiteLd(o: {
  name: string;
  /** `https://<host>`, no trailing slash. */
  origin: string;
  /** The home page in the visited language. */
  url: string;
  /** The search page in the visited language (`https://<host>/ar/search`). */
  searchUrl: string;
  locale: SiteLocale;
}) {
  if (!o.name.trim() || !https(o.url) || !https(o.searchUrl) || !https(o.origin)) return [];
  return [
    {
      "@context": CONTEXT,
      "@type": "WebSite",
      "@id": websiteId(o.origin),
      name: o.name,
      url: o.url,
      inLanguage: o.locale,
      publisher: { "@id": organizationId(o.origin) },
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${o.searchUrl}?${SEARCH_PARAM}={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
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

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EVENT_TIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
/** A wall-clock time that names a real date and time (2026-02-31T10:00 does not). */
const realEventTime = (v: string): boolean => {
  if (!EVENT_TIME.test(v)) return false;
  const d = new Date(`${v}:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 16) === v;
};

/** Words as plain text for a description: markup and entities dropped, spaces collapsed, shortened. */
function plain(value: string, max = 300): string {
  const clean = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&(?:quot|#34);/gi, '"')
    .replace(/&(?:apos|#39);/gi, "'")
    .replace(/&(?:[a-z]+|#\d+|#x[\da-f]+);/gi, " ")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** The academy as the provider or organizer of a node: a reference to the one organization node. */
const organizationRef = (o: { name: string; origin: string; url: string }) => ({
  "@type": "SportsOrganization",
  "@id": organizationId(o.origin),
  name: o.name,
  url: o.url,
});

type ContactAddress = Pick<
  SiteContactSection,
  "address" | "city" | "region" | "postalCode" | "country"
>;

/**
 * A branch (or the branch a programme or trial runs at) as a Place: its name, its street address
 * (the city, region and country of the contact section only when that section names the same
 * street), and its own pin. No street address, no place.
 */
function branchPlace(
  branch: SiteLiveItem | undefined,
  contact: ContactAddress | null | undefined,
  locale: SiteLocale,
  fallback: SiteLocale,
) {
  if (!branch) return null;
  const same = !!contact?.address && sameAddress(branch.address, contact.address);
  const address = postalAddress(
    {
      address: branch.address ?? undefined,
      ...(same
        ? {
            city: contact!.city,
            region: contact!.region,
            postalCode: contact!.postalCode,
            country: contact!.country,
          }
        : {}),
    },
    locale,
    fallback,
  );
  const name =
    text(branch.label, locale, fallback) || text(branch.place ?? undefined, locale, fallback);
  if (!address || !name) return null;
  const geo = geoCoordinates(branch.location);
  return { "@type": "Place", name, address, ...(geo ? { geo } : {}) };
}

/** The weekly slots as schema.org Schedules: one per distinct start and end, with its days. */
function courseSchedules(slots: readonly { weekday: number; start: string; end: string }[]) {
  const groups = new Map<string, { start: string; end: string; days: Set<number> }>();
  for (const s of slots) {
    if (!Number.isInteger(s.weekday) || s.weekday < 0 || s.weekday > 6) continue;
    if (!CLOCK_TIME.test(s.start) || !CLOCK_TIME.test(s.end)) continue;
    const key = `${s.start}-${s.end}`;
    const g = groups.get(key) ?? { start: s.start, end: s.end, days: new Set<number>() };
    g.days.add(s.weekday);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
    .map((g) => ({
      "@type": "Schedule",
      repeatFrequency: "P1W",
      byDay: [...g.days].sort((a, b) => a - b).map((d) => `${CONTEXT}/${WEEKDAYS[d]}`),
      startTime: g.start,
      endTime: g.end,
    }));
}

/**
 * One Course per live programme (an item of a programmes section; once per key). A programme with
 * no title, or with neither a weekly slot nor an age range, adds nothing. Each Course names the
 * academy as provider, the ages the programme publishes (open-ended stays open), and one
 * CourseInstance: onsite, its weekly schedule (days and clock times as published, the venue's
 * local time) and its branch as the location when the programme names one. Never a price (the
 * fee is not a Course property search engines read here), never a person. `open` is the site's
 * robots switch: a closed site, or one outside production, emits nothing.
 */
export function coursesLd(o: {
  open: boolean;
  programmes: readonly SiteLiveItem[];
  /** The branches the site shows, to find where a programme runs (`SiteLiveItem.branch`). */
  branches: readonly SiteLiveItem[];
  contact?: ContactAddress | null;
  provider: { name: string; origin: string; url: string };
  locale: SiteLocale;
  fallback: SiteLocale;
}) {
  if (!o.open) return [];
  const seen = new Set<string>();
  return o.programmes.flatMap((p) => {
    if (seen.has(p.key)) return [];
    seen.add(p.key);
    const name = text(p.label, o.locale, o.fallback);
    const schedules = courseSchedules(p.slots ?? []);
    const ages = typicalAgeRange({ min: p.minAge, max: p.maxAge });
    if (!name || (!schedules.length && !ages)) return [];
    const description = plain(text(p.description ?? undefined, o.locale, o.fallback));
    const people = audience({ min: p.minAge, max: p.maxAge });
    const place = branchPlace(
      p.branch ? o.branches.find((b) => b.key === p.branch) : undefined,
      o.contact,
      o.locale,
      o.fallback,
    );
    return [
      {
        "@context": CONTEXT,
        "@type": "Course",
        name,
        ...(description ? { description } : {}),
        provider: organizationRef(o.provider),
        ...(people ? { audience: people } : {}),
        ...(ages ? { typicalAgeRange: ages } : {}),
        ...(schedules.length || place
          ? {
              hasCourseInstance: {
                "@type": "CourseInstance",
                courseMode: "onsite",
                ...(schedules.length ? { courseSchedule: schedules } : {}),
                ...(place ? { location: place } : {}),
              },
            }
          : {}),
      },
    ];
  });
}

/**
 * One SportsEvent per trial session the live data dates and that has not passed (as
 * `upcomingSiteEvents`: ended before yesterday, UTC, is dropped). A trial without a start and end
 * time emits nothing: the dates are never worked out from a programme's weekly slots. The venue is
 * the trial's place, else its branch; no venue or street address, no node (as `eventsLd`). The ages
 * and pin come with the trial. Not priced and not claimed free. A trial that `listed` already
 * shows (same start and end) is left out, so the events section and the trials section never
 * write one session twice. `open` is the site's robots switch.
 */
export function trialEventsLd(o: {
  open: boolean;
  now: Date;
  trials: readonly SiteLiveItem[];
  branches: readonly SiteLiveItem[];
  contact?: ContactAddress | null;
  /** Events the page lists already (`SiteEventItem`), to avoid a second node for the same session. */
  listed?: readonly { startsAt: string; endsAt: string }[];
  organizer: { name: string; origin: string; url: string };
  pageUrl: string;
  abs: (path: string) => string;
  locale: SiteLocale;
  fallback: SiteLocale;
}) {
  if (!o.open) return [];
  const cutoff = new Date(o.now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const seen = new Set<string>();
  const events: EventWithFacts[] = [];
  for (const t of o.trials) {
    if (seen.has(t.key)) continue;
    seen.add(t.key);
    if (!t.startsAt || !t.endsAt || !realEventTime(t.startsAt) || !realEventTime(t.endsAt))
      continue;
    if (t.endsAt < t.startsAt || t.endsAt.slice(0, 10) < cutoff) continue;
    if (o.listed?.some((e) => e.startsAt === t.startsAt && e.endsAt === t.endsAt)) continue;
    const branch = t.branch ? o.branches.find((b) => b.key === t.branch) : undefined;
    const at = branchPlace(branch, o.contact, o.locale, o.fallback);
    const venue = t.place ?? branch?.label;
    const address = t.address ?? branch?.address;
    if (!venue || !address) continue;
    const same = !!o.contact?.address && sameAddress(address, o.contact.address);
    // The trial's words as plain text in each language (markup and entities dropped).
    const cleaned = Object.entries(t.description ?? {}).flatMap(([l, v]) =>
      typeof v === "string" && plain(v) ? [[l, plain(v)] as const] : [],
    );
    const words = cleaned.length ? (Object.fromEntries(cleaned) as SiteText) : undefined;
    events.push({
      type: "trial",
      title: t.label,
      ...(words ? { description: words } : {}),
      startsAt: t.startsAt,
      endsAt: t.endsAt,
      venue,
      address,
      ...(same ? { city: o.contact!.city, country: o.contact!.country } : {}),
      // the branch's pin belongs to the branch's address: not to a trial held at another address
      ...(at?.geo && (!t.address || (branch?.address && sameAddress(t.address, branch.address)))
        ? { geo: branch!.location }
        : {}),
      ages: { min: t.minAge, max: t.maxAge },
    });
  }
  return eventsLd({
    events: events.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    organizer: o.organizer,
    pageUrl: o.pageUrl,
    abs: o.abs,
    locale: o.locale,
    fallback: o.fallback,
  });
}

/** JSON for an inline ld+json script: `<` escaped so content can never close the tag. */
export const ldJson = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");
