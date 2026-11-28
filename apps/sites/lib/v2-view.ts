import type {
  PublicSiteDocument,
  SiteDocument,
  SiteSection,
  SiteLiveItem,
  SiteLocale,
  SiteText,
  SiteWeekStart,
  SiteWeeklySlot,
} from "@academorix/domain";

import { intl } from "./intl.ts";
import { LOCALES, commaOf, viewOf } from "./locales.ts";

/*
 * Pure helpers for the redesigned academy site (plan sites-builder-2026-11-12, Stage 1): what a
 * section shows, worked out from the public document and the public live data. No I/O and
 * type-only imports, so scripts/site-v2.test.mjs loads this file directly.
 */

/** Text in `locale`, else the default language, else any (= siteText, without the domain import). */
export const tx = (
  t: SiteText | null | undefined,
  locale: SiteLocale,
  fallback: SiteLocale,
): string =>
  t?.[locale]?.trim() ||
  t?.[fallback]?.trim() ||
  Object.values(t ?? {})
    .find((v) => typeof v === "string" && v.trim())
    ?.trim() ||
  "";

/** The rel of a link the academy typed to another site (search engines and safety, review F13). */
export const OUTBOUND_REL = "nofollow ugc noopener noreferrer";

/** The element id of a section anchor: prefixed, so content never names one of the frame's ids. */
export const anchorId = (anchor: string | null | undefined): string | undefined =>
  anchor && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(anchor) ? `s-${anchor}` : undefined;

/** A page href with an in-page anchor rewritten to the prefixed id (`/#trials` → `/#s-trials`). */
export const anchorHref = (href: string): string =>
  href.startsWith("/") && href.includes("#")
    ? href.replace(/#([a-z0-9-]+)$/, (_m, a: string) => `#s-${a}`)
    : href;

/**
 * Where you are (ui.md "Current place", ACA-998): a menu link to the page shown is the current page
 * ("page"); a link to a page the shown one sits under (`/programmes` on `/programmes/u10`) marks the
 * section ("true"). A link to a place on a page, a link that leaves the site and the home page as a
 * parent mark nothing. `href` is the link as the academy typed it, `path` the page's own path.
 */
export function wherePage(href: string, path: string): "page" | "true" | undefined {
  const at = href.split("?")[0] ?? "";
  if (at.includes("#") || !at.startsWith("/")) return undefined;
  const to = at.length > 1 ? at.replace(/\/+$/, "") : at;
  if (to === path) return "page";
  return to !== "/" && path.startsWith(`${to}/`) ? "true" : undefined;
}

/** The weekday's name in the visited language (0 = Sunday). */
export function weekdayName(
  day: number,
  locale: SiteLocale,
  style: "long" | "short" = "short",
): string {
  // 2026-11-01 is a Sunday.
  return new Intl.DateTimeFormat(intl(locale), { weekday: style, timeZone: "UTC" }).format(
    new Date(Date.UTC(2026, 10, 1 + day)),
  );
}

/**
 * How every academy site writes a clock time (the boards: "16:30", "من 09:00 إلى 09:45"): 24-hour,
 * two-digit hours, Western digits in every language.
 */
export const CLOCK = {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  numberingSystem: "latn",
} as const satisfies Intl.DateTimeFormatOptions;

/**
 * A span of clock times as the boards write it, in words: "09:00 to 10:00", "من 09:00 إلى 10:00",
 * "с 09:00 до 10:00". Each time is digits only, so it reads left to right inside Arabic.
 */

/** Two clock times already written ("09:00", "10:00") as one span in the visited language. */
export const clockSpan = (a: string, b: string, locale: SiteLocale): string =>
  viewOf(locale).span.replace("{a}", a).replace("{b}", b);

/** "17:00" → "17:00" in every language (24-hour, Western digits). */
export function timeText(hhmm: string, locale: SiteLocale): string {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return new Intl.DateTimeFormat(intl(locale), { ...CLOCK, timeZone: "UTC" }).format(
    new Date(Date.UTC(2026, 0, 1, h, m)),
  );
}

/** The days a group trains: "Sun, Tue · 17:00" (distinct start times joined). */
export function daysLine(slots: readonly SiteWeeklySlot[], locale: SiteLocale): string {
  if (!slots.length) return "";
  const days = [...new Set(slots.map((s) => s.weekday))].map((d) => weekdayName(d, locale));
  const times = [...new Set(slots.map((s) => s.start))].map((t) => timeText(t, locale));
  const list = new Intl.ListFormat(intl(locale), { style: "short", type: "conjunction" });
  return `${list.format(days)} · ${list.format(times)}`;
}

/** "Ages 8 to 10" (labels give the words). */
export function agesLine(
  min: number | null | undefined,
  max: number | null | undefined,
  words: { ages: string; agesTo: string; agesUpTo: string },
): string {
  if (typeof max !== "number") return "";
  if (typeof min !== "number" || min === max) return words.agesUpTo.replace("{max}", String(max));
  return words.ages.replace("{min}", String(min)).replace("{max}", String(max));
}

/** The weekdays of the week in order, from the academy's first day. */
export function weekOrder(start: SiteWeekStart | undefined): number[] {
  const first = start === "mon" ? 1 : start === "sat" ? 6 : 0;
  return Array.from({ length: 7 }, (_, i) => (first + i) % 7);
}

export interface ScheduleTable {
  /** The weekdays that have at least one session, in week order. */
  days: number[];
  rows: { key: string; label: string; cells: (string[] | null)[] }[];
}

/** A group × weekday table: each cell the start times that day, null = no training. */
export function scheduleTable(
  items: readonly SiteLiveItem[],
  locale: SiteLocale,
  fallback: SiteLocale,
  weekStart: SiteWeekStart | undefined,
): ScheduleTable {
  const used = new Set(items.flatMap((i) => (i.slots ?? []).map((s) => s.weekday)));
  const days = weekOrder(weekStart).filter((d) => used.has(d));
  return {
    days,
    rows: items
      .filter((i) => (i.slots ?? []).length > 0)
      .map((i) => ({
        key: i.key,
        label: tx(i.label, locale, fallback),
        cells: days.map((d) => {
          const at = (i.slots ?? []).filter((s) => s.weekday === d);
          return at.length
            ? at.map((s) => clockSpan(timeText(s.start, locale), timeText(s.end, locale), locale))
            : null;
        }),
      })),
  };
}

/** The date block of a trial: short month and day number, from a wall time `YYYY-MM-DDTHH:mm`. */
export function dateBlock(wall: string, locale: SiteLocale): { month: string; day: string } {
  const d = new Date(`${wall.slice(0, 10)}T12:00:00Z`);
  return {
    month: new Intl.DateTimeFormat(intl(locale), { month: "short", timeZone: "UTC" }).format(d),
    day: new Intl.DateTimeFormat(intl(locale), { day: "numeric", timeZone: "UTC" }).format(d),
  };
}

/** "Saturday, 09:00 to 10:00" from two wall times (formatted as UTC: no zone shifts them). */
export function whenLine(startsAt: string, endsAt: string, locale: SiteLocale): string {
  const a = new Date(`${startsAt}:00Z`);
  const b = new Date(`${endsAt}:00Z`);
  const day = new Intl.DateTimeFormat(intl(locale), { weekday: "long", timeZone: "UTC" }).format(a);
  const t = new Intl.DateTimeFormat(intl(locale), { ...CLOCK, timeZone: "UTC" });
  return `${day}${commaOf(locale)}${clockSpan(t.format(a), t.format(b), locale)}`;
}

/** The live items of a section, or null when the live data didn't come (render without them). */
export function liveItems(
  data: { sections: { sectionId: string; items: SiteLiveItem[] }[] } | null,
  sectionId: string,
): SiteLiveItem[] | null {
  if (!data) return null;
  return data.sections.find((s) => s.sectionId === sectionId)?.items ?? [];
}

/** The page of a public document at a path (the same normalisation as v1's `sitePath`). */
export function pageAt(doc: PublicSiteDocument, path: string) {
  const p = `/${path
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "")}`;
  return doc.pages.find((x) => x.path === p) ?? null;
}

/**
 * A branch's sports as the visited language names them (`nameOf` asks the sport registry): each
 * key once, in the order given; a key the registry doesn't know is left out, never shown raw.
 */
export function sportNames(
  keys: readonly string[] | null | undefined,
  nameOf: (key: string) => string | null,
): string[] {
  const names = [...new Set(keys ?? [])].map(nameOf).filter((n): n is string => !!n);
  return [...new Set(names)];
}

/** The corner steps of the academy's theme (`theme.radius`, as @academorix/theming's RADIUS_STEPS). */
export type SiteRadius = "none" | "sm" | "md" | "lg" | "full";

const RADII: readonly SiteRadius[] = ["none", "sm", "md", "lg", "full"];

/**
 * The picture shape of a redesigned site, from the academy's theme: its radius step, set on <body> as
 * the class `st-r-<step>` by siteTheme (lib/site-theme.ts; public/v3/site.css part 1d maps each step
 * to `--st-radius-media`). It shapes picture areas only (imagery, card and post media, the gallery,
 * coach pictures, the map); controls 4 px, surfaces 6 px and chips as pills keep their role (lead
 * ruling SITE-T17: an academy never chooses them). null (no theme, or a value we don't know) keeps
 * the preset's own picture corners.
 */
export const radiusStep = (radius: unknown): SiteRadius | null =>
  RADII.includes(radius as SiteRadius) ? (radius as SiteRadius) : null;

/**
 * The languages the not-found view offers: exactly the home page's (its language links lead
 * home), worked out as `pageLocales` (lib/seo.ts) does for a page (the document's enabled languages
 * only), so the frame matches.
 */
export function notFoundLanguages(doc: PublicSiteDocument, fallback: SiteLocale): SiteLocale[] {
  const home = pageAt(doc, "/");
  return LOCALES.filter(
    (l) => l === fallback || (!!home?.title[l]?.trim() && doc.locales.includes(l)),
  );
}

/** The first letter of the academy's name, for the brand mark when there is no logo. */
export const initial = (name: string): string => [...name.trim()][0]?.toUpperCase() ?? "";

// --- JSON-LD from real data only (review F13: a node only when complete) ------------------------

const CONTEXT = "https://schema.org";

/** FAQPage from the questions the academy wrote. */
export function faqLd(items: { question: string; answer: string }[]) {
  const qs = items.filter((i) => i.question && i.answer);
  return qs.length
    ? [
        {
          "@context": CONTEXT,
          "@type": "FAQPage",
          mainEntity: qs.map((q) => ({
            "@type": "Question",
            name: q.question,
            acceptedAnswer: { "@type": "Answer", text: q.answer },
          })),
        },
      ]
    : [];
}

/** A Course per programme that has a description (none without: thin), the academy as provider. */
export function coursesLd(
  items: { name: string; description: string }[],
  provider: { name: string; id: string; url: string },
) {
  return items
    .filter((i) => i.name && i.description)
    .map((i) => ({
      "@context": CONTEXT,
      "@type": "Course",
      name: i.name,
      description: i.description,
      provider: {
        "@type": "SportsOrganization",
        "@id": provider.id,
        name: provider.name,
        url: provider.url,
      },
    }));
}

/** A SportsActivityLocation per branch with a typed street address (and its pin when there is one). */
export function placesLd(
  items: { name: string; address: string; location: { lat: number; lng: number } | null }[],
  org: { id: string },
) {
  return items
    .filter((i) => i.name && i.address)
    .map((i) => ({
      "@context": CONTEXT,
      "@type": "SportsActivityLocation",
      name: i.name,
      address: { "@type": "PostalAddress", streetAddress: i.address },
      ...(i.location
        ? {
            geo: { "@type": "GeoCoordinates", latitude: i.location.lat, longitude: i.location.lng },
          }
        : {}),
      parentOrganization: { "@id": org.id },
    }));
}

/** "Get directions": a plain link to a map search (no map script, no tracking). */
export function directionsUrl(o: {
  address?: string;
  location?: { lat: number; lng: number } | null;
}): string | null {
  const q = o.location ? `${o.location.lat},${o.location.lng}` : o.address?.trim();
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

const V1_KINDS = new Set(["hero", "text", "features", "cta", "contact", "events"]);

/**
 * A v2 public document in the classic shape, for everything the two renderers share: page
 * lookup, titles and SEO, hreflang, the sitemap, robots and the organization / breadcrumb /
 * typed-event JSON-LD. The page body is drawn by the v2 renderer from the v2 document itself;
 * the sections kept here are only those whose v1 fields those helpers read.
 */
export function classicShell(doc: PublicSiteDocument): SiteDocument {
  return {
    // Fifteen languages here, three in the classic shape: the helpers only use it as a key.
    defaultLocale: doc.defaultLocale as SiteDocument["defaultLocale"],
    menus: { header: doc.header.links, footer: doc.footer.links },
    pages: doc.pages.map((p) => ({
      path: p.path,
      title: p.title,
      ...(p.seo ? { seo: p.seo } : {}),
      sections: p.sections.filter((s) => V1_KINDS.has(s.kind)) as unknown as SiteSection[],
    })),
    seo: doc.seo,
  };
}
