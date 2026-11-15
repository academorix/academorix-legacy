import type {
  PublicSiteDocument,
  PublicSiteSection,
  SiteContactSectionV2,
  SiteLink,
  SiteLiveData,
  SiteLiveItem,
  SiteLocale,
  SiteText,
} from "@academorix/domain";

/** English dates in the boards' British order (lead decision A2; as `intl` in lib/intl.ts, kept here so the tests load this file directly). */
const intl = (locale: string): string => (locale === "en" ? "en-GB" : locale);

/*
 * What the booking and registration hand-off pages show (`/trial`, `/register`; canvas
 * SiteTrialBook step 1, SiteRegister), worked out from the published public document and the
 * public live data. Pure, with type-only imports, so scripts/site-booking.test.mjs loads this file
 * directly; the visited-language text function is passed in (`Tx`, lib/v2-view.ts `tx`).
 *
 * There is no public trial-request or enquiry endpoint yet (plan Stage 4 `POST /sites/forms`), so
 * these pages never collect a detail: they show the academy's chosen dates or groups, let the
 * visitor pick one with a plain link (a path segment, no client state, no cookie) and hand off to
 * the link the academy set on its trials ("booking") or programmes ("register") section. Without
 * such a link they point to the academy's contact details instead.
 */

export type Tx = (
  t: SiteText | null | undefined,
  locale: SiteLocale,
  fallback: SiteLocale,
) => string;

export const TRIAL_BASE = "/trial";
export const REGISTER_BASE = "/register";

/** What a booking path asks for: the list, the list at one place, or one picked record. */
export type BookingView =
  | { view: "list" }
  | { view: "at"; key: string }
  | { view: "pick"; key: string };

/** A live key or a place key in a path: opaque, URL-safe, short. */
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The view a path under `base` asks for, or null when the path is not one of ours:
 * `/trial`, `/trial/at/<place>`, `/trial/date/<key>`; `/register`, `/register/group/<key>`.
 */
export function bookingView(path: string, base: string): BookingView | null {
  const p = path.replace(/\/+$/, "") || "/";
  if (p.toLowerCase() === base) return { view: "list" };
  if (!p.toLowerCase().startsWith(`${base}/`)) return null;
  const rest = p.slice(base.length + 1).split("/");
  if (rest.length !== 2 || !KEY.test(rest[1] ?? "")) return null;
  const [what, key] = rest as [string, string];
  if (base === TRIAL_BASE && what === "at") return { view: "at", key };
  if (base === TRIAL_BASE && what === "date") return { view: "pick", key };
  if (base === REGISTER_BASE && what === "group") return { view: "pick", key };
  return null;
}

/** The path of a view (the inverse of `bookingView`). */
export function viewPath(base: string, v: BookingView): string {
  if (v.view === "list") return base;
  if (v.view === "at") return `${base}/at/${v.key}`;
  return `${base}/${base === TRIAL_BASE ? "date" : "group"}/${v.key}`;
}

type Kind = PublicSiteSection["kind"];
type SectionOf<K extends Kind> = Extract<PublicSiteSection, { kind: K }>;

/** Every section of a kind across the published pages, in document order. */
export function sectionsOf<K extends Kind>(doc: PublicSiteDocument, kind: K): SectionOf<K>[] {
  return doc.pages.flatMap((p) => p.sections.filter((s): s is SectionOf<K> => s.kind === kind));
}

/** Whether the document has a page the academy wrote at `path` (it always wins). */
export const hasPage = (doc: PublicSiteDocument, path: string): boolean =>
  doc.pages.some((p) => p.path === path);

/**
 * Whether a generated booking page answers `path` for this document: one of our views, no page
 * the academy wrote at the base path, and at least one section of the kind it is built from.
 */
export function bookingMatches(
  path: string,
  doc: PublicSiteDocument,
  base: string,
  kind: "trials" | "programmes",
): boolean {
  return !!bookingView(path, base) && !hasPage(doc, base) && sectionsOf(doc, kind).length > 0;
}

/**
 * The academy's link, when it leads somewhere other than this generated page. A link back to
 * `base` (the sample sites point "Book a place" at `/trial`) would only go round in a circle:
 * that is no hand-off, and the page shows the academy's contact details instead.
 */
export function handOff(link: SiteLink | null | undefined, base: string): SiteLink | null {
  const href = link?.href?.trim();
  if (!link || !href) return null;
  if (href.startsWith("/")) {
    const path = (href.split(/[?#]/)[0] ?? "").replace(/\/+$/, "").toLowerCase() || "/";
    const bare = path.replace(/^\/(?:en|ar|ru)(?=\/|$)/, "") || "/";
    if (bare === base || bare.startsWith(`${base}/`)) return null;
  }
  return link;
}

/** The wall time of `now` in the academy's zone, `YYYY-MM-DDTHH:mm` (UTC if the zone is unknown). */
export function wallNow(now: Date, timeZone: string | undefined): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  } catch {
    return now.toISOString().slice(0, 16);
  }
}

/** A short, stable, opaque key for a place the academy typed (FNV-1a of its default-language words). */
export function placeKey(words: string): string | null {
  const w = words.trim().toLowerCase().replace(/\s+/g, " ");
  if (!w) return null;
  let h = 0x811c9dc5;
  for (const ch of w) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export interface TrialPick {
  item: SiteLiveItem & { startsAt: string };
  /** The academy's booking link for it, when that is a real hand-off. */
  booking: SiteLink | null;
  /** The place's key (null when the academy gave none). */
  place: string | null;
}

/**
 * The upcoming trial dates of every trials section, each once (the first section listing a date
 * gives its booking link, else a later one that has a link), soonest first. Null when the live
 * data didn't come. "Upcoming" compares wall times in the academy's zone: a session still running
 * is kept.
 */
export function trialPicks(
  doc: PublicSiteDocument,
  live: SiteLiveData | null,
  o: { now: Date; tx: Tx; fallback: SiteLocale },
): TrialPick[] | null {
  if (!live) return null;
  const nowWall = wallNow(o.now, live.timeZone);
  const seen = new Map<string, TrialPick>();
  for (const s of sectionsOf(doc, "trials")) {
    const booking = handOff(s.booking, TRIAL_BASE);
    const items = live.sections.find((x) => x.sectionId === s.id)?.items ?? [];
    for (const it of items) {
      if (!it.startsAt || (it.endsAt ?? it.startsAt) < nowWall) continue;
      const had = seen.get(it.key);
      if (had) {
        had.booking ??= booking;
        continue;
      }
      seen.set(it.key, {
        item: it as TrialPick["item"],
        booking,
        place: placeKey(o.tx(it.place, o.fallback, o.fallback)),
      });
    }
  }
  return [...seen.values()].sort((a, b) =>
    a.item.startsAt < b.item.startsAt ? -1 : a.item.startsAt > b.item.startsAt ? 1 : 0,
  );
}

export interface PlaceChoice {
  key: string;
  label: SiteText;
  /** The soonest date there. */
  next: string;
}

/** The distinct places of the dates, in order of their soonest date (the place filter). */
export function placeChoices(picks: readonly TrialPick[]): PlaceChoice[] {
  const out = new Map<string, PlaceChoice>();
  for (const p of picks)
    if (p.place && p.item.place && !out.has(p.place))
      out.set(p.place, { key: p.place, label: p.item.place, next: p.item.startsAt });
  return [...out.values()];
}

export interface GroupPick {
  item: SiteLiveItem;
  /** The academy's registration link for it, when that is a real hand-off. */
  register: SiteLink | null;
  /** Whether the section that lists it shows fees. */
  showFee: boolean;
}

/**
 * The groups of every programmes section, each once, in document order (the first section listing
 * a group gives its link and fee choice; a later one fills a missing link). Null when the live
 * data didn't come.
 */
export function groupPicks(doc: PublicSiteDocument, live: SiteLiveData | null): GroupPick[] | null {
  if (!live) return null;
  const seen = new Map<string, GroupPick>();
  for (const s of sectionsOf(doc, "programmes")) {
    const register = handOff(s.register, REGISTER_BASE);
    const items = live.sections.find((x) => x.sectionId === s.id)?.items ?? [];
    for (const it of items) {
      const had = seen.get(it.key);
      if (had) had.register ??= register;
      else seen.set(it.key, { item: it, register, showFee: !!s.showFee });
    }
  }
  return [...seen.values()];
}

/** The first hand-off link of any section of the kind (the page's button when the list is down). */
export function firstHandOff(
  doc: PublicSiteDocument,
  kind: "trials" | "programmes",
): SiteLink | null {
  const base = kind === "trials" ? TRIAL_BASE : REGISTER_BASE;
  for (const s of sectionsOf(doc, kind)) {
    const link = handOff(
      s.kind === "trials" ? s.booking : s.kind === "programmes" ? s.register : null,
      base,
    );
    if (link) return link;
  }
  return null;
}

export interface ContactWays {
  phone: string | null;
  email: string | null;
  address: SiteText[];
  /** The page that carries the academy's contact section, when it is not the home page. */
  page: string | null;
}

/**
 * The academy's call / email / visit details from its contact sections (the first that has each),
 * or null when the site has none. Only what the academy published on its own site.
 */
export function contactWays(doc: PublicSiteDocument): ContactWays | null {
  let phone: string | null = null;
  let email: string | null = null;
  let address: SiteText[] = [];
  let page: string | null = null;
  for (const p of doc.pages)
    for (const s of p.sections) {
      if (s.kind !== "contact") continue;
      const c = s as SiteContactSectionV2;
      const has = (t: SiteText | undefined) => !!t && Object.values(t).some((v) => !!v?.trim());
      if (!phone && c.phone?.trim()) phone = c.phone.trim();
      if (!email && c.email?.trim()) email = c.email.trim();
      if (!address.length) address = [c.address, c.city, c.region].filter(has) as SiteText[];
      if (!page && p.path !== "/") page = p.path;
    }
  return phone || email || address.length ? { phone, email, address, page } : null;
}

/** A phone number as a `tel:` href (digits and a leading plus only). */
export const telHref = (phone: string): string => `tel:${phone.replace(/[^0-9+]/g, "")}`;

/** The languages a generated page exists in: the site's published ones, the default first. */
export function bookingLocales(doc: PublicSiteDocument): SiteLocale[] {
  const all: SiteLocale[] = ["en", "ar", "ru"];
  return all.filter((l) => l === doc.defaultLocale || doc.locales.includes(l));
}

/** "Monday 16 November" in the visited language, from a wall time (formatted as UTC: no shift). */
export function longDate(wall: string, locale: SiteLocale): string {
  return new Intl.DateTimeFormat(intl(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${wall.slice(0, 10)}T12:00:00Z`));
}

/** The comma between two parts of a line in the visited language. */
export const comma = (locale: SiteLocale): string => (locale === "ar" ? "، " : ", ");

/** The short weekday of a wall time ("Mon"). */
export function shortDay(wall: string, locale: SiteLocale): string {
  return new Intl.DateTimeFormat(intl(locale), { weekday: "short", timeZone: "UTC" }).format(
    new Date(`${wall.slice(0, 10)}T12:00:00Z`),
  );
}

/** "17:00 to 18:00" ("من 17:00 إلى 18:00") from two wall times; the start alone without an end. */
export function timeRange(
  startsAt: string,
  endsAt: string | undefined,
  locale: SiteLocale,
): string {
  // The site's clock (CLOCK and clockSpan in lib/v2-view.ts; this file is loaded by the tests on
  // its own, so it carries its own copy): 24-hour, two-digit hours, Western digits, in words.
  const f = new Intl.DateTimeFormat(intl(locale), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    numberingSystem: "latn",
    timeZone: "UTC",
  });
  const a = new Date(`${startsAt}:00Z`);
  if (!endsAt) return f.format(a);
  const b = f.format(new Date(`${endsAt}:00Z`));
  return locale === "ar"
    ? `من ${f.format(a)} إلى ${b}`
    : locale === "ru"
      ? `с ${f.format(a)} до ${b}`
      : `${f.format(a)} to ${b}`;
}
