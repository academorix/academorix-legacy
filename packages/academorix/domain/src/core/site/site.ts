import { readGoogleVerification } from "./site-google-verification";

// ───────────────────────────── academy website (ADR-0021, row 15.22) ─────────────────────────────
//
// The public academy website is a schema-driven page model: menus, pages made of allow-listed
// sections, and SEO. No raw HTML, no scripts, no free-form CSS — the site renders these with the
// academy's theme. Shared by the marketing service (validation on save) and `apps/sites/renderer` (render).

/**
 * The fifteen languages of a schema 2 site (owner, 16 Nov 2026; metadata in `site-locales.ts`).
 * Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types.
 */
export type SiteLocale =
  | "en"
  | "ar"
  | "hi"
  | "ur"
  | "bn"
  | "ml"
  | "fil"
  | "fa"
  | "ru"
  | "zh-Hans"
  | "fr"
  | "es"
  | "pt-BR"
  | "de"
  | "tr";
export const SITE_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const satisfies readonly SiteLocale[];

/**
 * The three languages of a classic (schema 1) site. Classic sites never change: they keep these
 * three and nothing else (validation, the sites app's classic renderer).
 */
export type ClassicSiteLocale = "en" | "ar" | "ru";
export const CLASSIC_SITE_LOCALES = [
  "en",
  "ar",
  "ru",
] as const satisfies readonly ClassicSiteLocale[];

/** Text per language; the site's `defaultLocale` is the one every required text must have. */
export type SiteText = Partial<Record<SiteLocale, string>>;

/** A menu entry or button: an internal page path (`/programs`), `https://…`, `mailto:` or `tel:`. */
export interface SiteLink {
  label: SiteText;
  href: string;
}

export interface SiteHeroSection {
  kind: "hero";
  title: SiteText;
  subtitle?: SiteText;
  cta?: SiteLink;
}

export interface SiteTextSection {
  kind: "text";
  title?: SiteText;
  /** Plain text; blank lines separate paragraphs. */
  body: SiteText;
}

/**
 * A feature item's pictogram: a name of the brand pictogram set (`PICTOGRAMS` in
 * `@academorix/brand/pictograms`, without `symbol`, the Academorix mark), never an uploaded icon.
 * Spelled out for Encore's schema parser; apps/sites/renderer' tests pin it to the brand set.
 */
export type SitePictogram =
  | "programme-aquatic"
  | "programme-academic"
  | "programme-elite"
  | "programme-team"
  | "programme-individual"
  | "programme-combat"
  | "programme-youth"
  | "programme-community"
  | "session"
  | "attendance"
  | "athlete"
  | "coach"
  | "guardian"
  | "invoice"
  | "schedule"
  | "venue"
  | "report"
  | "message"
  | "payment"
  | "next"
  | "sport-football"
  | "sport-swimming"
  | "sport-basketball"
  | "sport-martial-arts"
  | "sport-tennis"
  | "sport-gymnastics"
  | "sport-athletics"
  | "sport-volleyball"
  | "sport-handball"
  | "sport-padel"
  | "sport-other"
  | "class"
  | "exam";

export const SITE_PICTOGRAMS = [
  "programme-aquatic",
  "programme-academic",
  "programme-elite",
  "programme-team",
  "programme-individual",
  "programme-combat",
  "programme-youth",
  "programme-community",
  "session",
  "attendance",
  "athlete",
  "coach",
  "guardian",
  "invoice",
  "schedule",
  "venue",
  "report",
  "message",
  "payment",
  "next",
  "sport-football",
  "sport-swimming",
  "sport-basketball",
  "sport-martial-arts",
  "sport-tennis",
  "sport-gymnastics",
  "sport-athletics",
  "sport-volleyball",
  "sport-handball",
  "sport-padel",
  "sport-other",
  "class",
  "exam",
] as const satisfies readonly SitePictogram[];

export const isSitePictogram = (v: unknown): v is SitePictogram =>
  typeof v === "string" && (SITE_PICTOGRAMS as readonly string[]).includes(v);

export interface SiteFeatureItem {
  title: SiteText;
  body: SiteText;
  /** An optional pictogram drawn above the title (canvas SiteSectionsText "Features, with pictograms"). */
  icon?: SitePictogram | null;
}

export interface SiteFeaturesSection {
  kind: "features";
  title?: SiteText;
  items: SiteFeatureItem[];
}

export interface SiteCtaSection {
  kind: "cta";
  title: SiteText;
  link: SiteLink;
}

export interface SiteContactSection {
  kind: "contact";
  title?: SiteText;
  email?: string | null;
  phone?: string | null;
  /** The street address (building, street, area). */
  address?: SiteText;
  city?: SiteText;
  region?: SiteText;
  postalCode?: string | null;
  /** ISO 3166-1 alpha-2, uppercase (`AE`). */
  country?: string | null;
  /** The academy's own public profiles (`https://…`), for visitors and search engines. */
  social?: string[];
}

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteEventKind = "session" | "camp" | "trial";
export const SITE_EVENT_KINDS = [
  "session",
  "camp",
  "trial",
] as const satisfies readonly SiteEventKind[];

/** A public price: integer minor units, never a float. */
export interface SiteEventPrice {
  amountMinor: number;
  /** ISO 4217, uppercase (`AED`). */
  currency: string;
}

/**
 * A public session, camp or trial day the academy chooses to advertise (row 11.4). The academy's
 * own words only: never an athlete, a guardian, a roster or a head count.
 */
export interface SiteEventItem {
  type: SiteEventKind;
  title: SiteText;
  description?: SiteText;
  /** The venue's local wall-clock time, `YYYY-MM-DDTHH:mm`. */
  startsAt: string;
  /** Same format; never before `startsAt`. */
  endsAt: string;
  cancelled?: boolean;
  /** The place's name ("Al Wasl Sports Club"). */
  venue: SiteText;
  /** The venue's street address. */
  address: SiteText;
  city?: SiteText;
  /** ISO 3166-1 alpha-2, uppercase (`AE`). */
  country?: string | null;
  /** Null or absent = no public price. `amountMinor: 0` = free. */
  price?: SiteEventPrice | null;
  /** Where to book: a page path (`/trials`) or `https://…`. */
  bookingUrl?: string | null;
}

export interface SiteEventsSection {
  kind: "events";
  title?: SiteText;
  items: SiteEventItem[];
}

export type SiteSection =
  | SiteHeroSection
  | SiteTextSection
  | SiteFeaturesSection
  | SiteCtaSection
  | SiteContactSection
  | SiteEventsSection;

export type SiteSectionKind = SiteSection["kind"];
export const SITE_SECTION_KINDS = [
  "hero",
  "text",
  "features",
  "cta",
  "contact",
  "events",
] as const satisfies readonly SiteSectionKind[];

export interface SiteSeo {
  title?: SiteText;
  description?: SiteText;
  /** An absolute `https://` image URL (1200×630 recommended). */
  ogImage?: string | null;
  /**
   * The share image as one of the academy's own website pictures (`img_…`, website 2 only): the
   * picture must be registered for the site and declared as showing nobody. Wins over `ogImage`
   * at the same level (site or page); `ogImage` stays the fallback for sites made before it.
   */
  ogImageKey?: string | null;
  /** Ask search engines not to index (a page, or the whole site when set on the site). */
  noIndex?: boolean;
  /**
   * The site's Google Search Console verification code (the `content` of Google's HTML-tag
   * method), for an academy on its free address. The site only; see `site-google-verification.ts`.
   */
  googleVerification?: string;
}

/**
 * The Search Console code from what an owner pastes (the code itself, or the whole
 * `<meta name="google-site-verification" content="…">` tag Search Console shows), or null when it
 * is neither, so nothing else ever reaches the page head. One rule for every caller: the strict
 * reader of `site-google-verification.ts` (SEO-T11).
 */
export function searchConsoleToken(raw: string | null | undefined): string | null {
  const read = readGoogleVerification(raw);
  return read.ok ? read.code : null;
}

export interface SitePage {
  /** `/` for home, else lowercase segments: `/programs`, `/about/coaches`. */
  path: string;
  title: SiteText;
  sections: SiteSection[];
  seo?: SiteSeo;
}

export interface SiteDocument {
  /** A classic site is en, ar or ru only (`CLASSIC_SITE_LOCALES`); schema 2 has fifteen. */
  defaultLocale: ClassicSiteLocale;
  menus: { header: SiteLink[]; footer: SiteLink[] };
  pages: SitePage[];
  seo: SiteSeo;
}

export const SITE_LIMITS = {
  pages: 20,
  sectionsPerPage: 20,
  menuLinks: 8,
  featureItems: 12,
  eventItems: 30,
  socialLinks: 8,
  label: 40,
  title: 120,
  seoDescription: 300,
  body: 4000,
  url: 500,
} as const;

/** A new academy's site: one home page titled with the academy name. */
export function emptySite(
  academyName: string,
  defaultLocale: ClassicSiteLocale = "en",
): SiteDocument {
  const name = { [defaultLocale]: academyName } as SiteText;
  return {
    defaultLocale,
    menus: { header: [], footer: [] },
    pages: [{ path: "/", title: name, sections: [{ kind: "hero", title: name }] }],
    seo: { title: name },
  };
}

// ─── policy pages (row 15.23): the academy's own privacy, terms, refund and safeguarding text ───

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SitePolicyKind = "privacy" | "terms" | "refunds" | "safeguarding";
export const SITE_POLICY_KINDS = [
  "privacy",
  "terms",
  "refunds",
  "safeguarding",
] as const satisfies readonly SitePolicyKind[];

/** Each policy lives at one well-known path, so footers and enrolment can link to it. */
export const SITE_POLICY_PATHS: Record<SitePolicyKind, string> = {
  privacy: "/privacy",
  terms: "/terms",
  refunds: "/refunds",
  safeguarding: "/safeguarding",
};

/** Starter page titles in every site language (the academy can rename them). */
export const SITE_POLICY_TITLES: Record<SitePolicyKind, SiteText> = {
  privacy: { en: "Privacy policy", ar: "سياسة الخصوصية", ru: "Политика конфиденциальности" },
  terms: { en: "Terms and conditions", ar: "الشروط والأحكام", ru: "Условия и положения" },
  refunds: { en: "Refund policy", ar: "سياسة الاسترداد", ru: "Политика возврата" },
  safeguarding: {
    en: "Safeguarding policy",
    ar: "سياسة حماية الأطفال",
    ru: "Политика защиты детей",
  },
};

/** The policy pages `doc` has, in `SITE_POLICY_KINDS` order. */
export function sitePolicies(doc: SiteDocument): { kind: SitePolicyKind; page: SitePage }[] {
  return SITE_POLICY_KINDS.flatMap((kind) => {
    const page = doc.pages.find((p) => p.path === SITE_POLICY_PATHS[kind]);
    return page ? [{ kind, page }] : [];
  });
}

/**
 * `doc` with the `kind` policy page added: a titled page with one empty text section (validation
 * asks for the text before save) and a footer link when the footer has room. Null when that page
 * already exists or the page limit is reached.
 */
export function addPolicyPage(doc: SiteDocument, kind: SitePolicyKind): SiteDocument | null {
  const path = SITE_POLICY_PATHS[kind];
  const taken = doc.pages.some((p) => p.path === path);
  if (taken || doc.pages.length >= SITE_LIMITS.pages) return null;
  const title = { ...SITE_POLICY_TITLES[kind] };
  const footer = doc.menus.footer;
  const link = footer.length < SITE_LIMITS.menuLinks && !footer.some((l) => l.href === path);
  return {
    ...doc,
    menus: { ...doc.menus, footer: link ? [...footer, { label: title, href: path }] : footer },
    pages: [...doc.pages, { path, title, sections: [{ kind: "text", body: {} }] }],
  };
}

const PATH = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;
const HTTPS = /^https:\/\/[^\s<>"']+$/;
const EVENT_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const EXTERNAL = /^(https:\/\/[^\s<>"']+|mailto:[^\s<>"']+|tel:\+?[0-9 ()-]{3,20})$/i;

/** The page path for a request path (`/Programs/` → `/programs`), or null when it can't be one. */
export function sitePath(input: string): string | null {
  const p = `/${input
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "")}`;
  return PATH.test(p) ? p : null;
}

/** Text in `locale`, else the site's default language, else any language present. */
export function siteText(
  t: SiteText | undefined,
  locale: SiteLocale,
  fallback: SiteLocale,
): string {
  if (!t) return "";
  return t[locale]?.trim() || t[fallback]?.trim() || Object.values(t).find((v) => v?.trim()) || "";
}

/** A `YYYY-MM-DDTHH:mm` wall-clock time that names a real date and time. */
export function isSiteEventTime(v: unknown): v is string {
  if (typeof v !== "string" || !EVENT_TIME.test(v)) return false;
  const d = new Date(`${v}:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 16) === v;
}

/**
 * The events still worth showing at `now`, soonest first: anything that ended before yesterday
 * (UTC) is dropped. A day of slack, because an event's time is the venue's local time.
 */
export function upcomingSiteEvents(items: readonly SiteEventItem[], now: Date): SiteEventItem[] {
  const cutoff = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  return items
    .filter((e) => isSiteEventTime(e.startsAt) && isSiteEventTime(e.endsAt))
    .filter((e) => e.endsAt.slice(0, 10) >= cutoff)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** The page at `path`, or null. */
export function sitePage(doc: SiteDocument, path: string): SitePage | null {
  const p = sitePath(path);
  return p ? (doc.pages.find((x) => x.path === p) ?? null) : null;
}

export interface ResolvedSeo {
  title: string;
  description: string;
  ogImage: string | null;
  /** The share picture's key (a website picture), only when the page or site chose one. */
  ogImageKey?: string;
  noIndex: boolean;
}

const shareChoice = (s: SiteSeo | undefined): { key: string | null; url: string | null } => ({
  key: s?.ogImageKey || null,
  url: s?.ogImage || null,
});

/** A page's SEO: the page's own values over the site's; the title becomes "Page · Site". */
export function siteSeoFor(doc: SiteDocument, page: SitePage, locale: SiteLocale): ResolvedSeo {
  const d = doc.defaultLocale;
  const pageHas = !!(page.seo?.ogImageKey || page.seo?.ogImage);
  const share = shareChoice(pageHas ? page.seo : doc.seo);
  const site = siteText(doc.seo.title, locale, d);
  const own = siteText(page.seo?.title, locale, d) || siteText(page.title, locale, d);
  return {
    title:
      page.path === "/"
        ? site || own
        : own && site && own !== site
          ? `${own} · ${site}`
          : own || site,
    description:
      siteText(page.seo?.description, locale, d) || siteText(doc.seo.description, locale, d),
    // The page's own choice (picture or address) wins whole over the site's; the renderer prefers
    // the picture and keeps the address as its fallback.
    ...(share.key ? { ogImageKey: share.key } : {}),
    ogImage: share.url,
    noIndex: !!(doc.seo.noIndex || page.seo?.noIndex),
  };
}

/** Problems with a site document (empty = valid). Messages name where, for the editor. */
export function validateSite(doc: SiteDocument): string[] {
  const out: string[] = [];
  if (!(CLASSIC_SITE_LOCALES as readonly string[]).includes(doc.defaultLocale))
    out.push(`language ${String(doc.defaultLocale)} is not available`);
  const d = doc.defaultLocale;

  const text = (where: string, t: SiteText | undefined, max: number, required: boolean) => {
    if (t === undefined || t === null) {
      if (required) out.push(`${where}: write it`);
      return;
    }
    for (const [lang, v] of Object.entries(t)) {
      if (!(CLASSIC_SITE_LOCALES as readonly string[]).includes(lang))
        out.push(`${where}: language ${lang} is not available`);
      else if (typeof v !== "string") out.push(`${where}: ${lang} must be text`);
      else if (v.length > max) out.push(`${where}: longer than ${max} characters`);
    }
    if (required && !t[d]?.trim()) out.push(`${where}: write it in ${d}`);
  };

  const paths = new Set<string>();
  if (!Array.isArray(doc.pages) || doc.pages.length === 0) out.push("pages: add a home page");
  else if (doc.pages.length > SITE_LIMITS.pages)
    out.push(`pages: at most ${SITE_LIMITS.pages} pages`);
  for (const [i, page] of (doc.pages ?? []).entries()) {
    const where = `pages[${i}]`;
    if (typeof page.path !== "string" || !PATH.test(page.path))
      out.push(`${where}: path must look like /programs`);
    else if (paths.has(page.path)) out.push(`${where}: ${page.path} is used twice`);
    else paths.add(page.path);
    text(`${where}.title`, page.title, SITE_LIMITS.title, true);
    if (page.seo) seo(`${where}.seo`, page.seo);
    if (!Array.isArray(page.sections)) {
      out.push(`${where}.sections: must be a list`);
      continue;
    }
    if (page.sections.length > SITE_LIMITS.sectionsPerPage)
      out.push(`${where}.sections: at most ${SITE_LIMITS.sectionsPerPage}`);
    for (const [j, s] of page.sections.entries()) section(`${where}.sections[${j}]`, s);
  }
  if (doc.pages?.length && !paths.has("/")) out.push("pages: add a home page (/)");

  for (const menu of ["header", "footer"] as const) {
    const links = doc.menus?.[menu];
    if (!Array.isArray(links)) {
      out.push(`menus.${menu}: must be a list`);
      continue;
    }
    if (links.length > SITE_LIMITS.menuLinks)
      out.push(`menus.${menu}: at most ${SITE_LIMITS.menuLinks} links`);
    for (const [i, l] of links.entries()) link(`menus.${menu}[${i}]`, l);
  }
  seo("seo", doc.seo ?? {});
  return out;

  function link(where: string, l: SiteLink | undefined) {
    if (!l || typeof l.href !== "string") {
      out.push(`${where}: add a link`);
      return;
    }
    text(`${where}.label`, l.label, SITE_LIMITS.label, true);
    if (l.href.length > SITE_LIMITS.url) out.push(`${where}: link is too long`);
    else if (l.href.startsWith("/")) {
      if (!PATH.test(l.href)) out.push(`${where}: link must look like /programs`);
      else if (!(doc.pages ?? []).some((p) => p.path === l.href))
        out.push(`${where}: no page at ${l.href}`);
    } else if (!EXTERNAL.test(l.href))
      out.push(`${where}: link must be a page, https://, mailto: or tel:`);
  }

  function seo(where: string, s: SiteSeo) {
    text(`${where}.title`, s.title, SITE_LIMITS.title, false);
    text(`${where}.description`, s.description, SITE_LIMITS.seoDescription, false);
    if (
      s.ogImage &&
      (!/^https:\/\/[^\s<>"']+$/.test(s.ogImage) || s.ogImage.length > SITE_LIMITS.url)
    )
      out.push(`${where}.ogImage: must be an https:// image address`);
    if (s.googleVerification && searchConsoleToken(s.googleVerification) !== s.googleVerification)
      out.push(`${where}.googleVerification: paste the code Google Search Console gives`);
  }

  function country(where: string, c: string | null | undefined) {
    if (c && !/^[A-Z]{2}$/.test(c))
      out.push(`${where}.country: use the two-letter country code, like AE`);
  }

  function event(where: string, e: SiteEventItem | undefined) {
    if (!e || typeof e !== "object") {
      out.push(`${where}: add an event`);
      return;
    }
    if (!(SITE_EVENT_KINDS as readonly string[]).includes(e.type))
      out.push(`${where}.type: choose session, camp or trial`);
    text(`${where}.title`, e.title, SITE_LIMITS.title, true);
    text(`${where}.description`, e.description, SITE_LIMITS.body / 4, false);
    text(`${where}.venue`, e.venue, SITE_LIMITS.title, true);
    text(`${where}.address`, e.address, SITE_LIMITS.title * 2, true);
    text(`${where}.city`, e.city, SITE_LIMITS.title, false);
    country(where, e.country);
    const start = isSiteEventTime(e.startsAt);
    const end = isSiteEventTime(e.endsAt);
    if (!start) out.push(`${where}.startsAt: choose when it starts`);
    if (!end) out.push(`${where}.endsAt: choose when it ends`);
    if (start && end && e.endsAt < e.startsAt)
      out.push(`${where}.endsAt: must not be before the start`);
    if (e.cancelled !== undefined && typeof e.cancelled !== "boolean")
      out.push(`${where}.cancelled: must be yes or no`);
    if (e.price) {
      if (!Number.isInteger(e.price.amountMinor) || e.price.amountMinor < 0)
        out.push(`${where}.price: must be a whole number of minor units, 0 or more`);
      if (typeof e.price.currency !== "string" || !/^[A-Z]{3}$/.test(e.price.currency))
        out.push(`${where}.price: use the three-letter currency code, like AED`);
    }
    if (e.bookingUrl) {
      if (typeof e.bookingUrl !== "string" || e.bookingUrl.length > SITE_LIMITS.url)
        out.push(`${where}.bookingUrl: link is too long`);
      else if (e.bookingUrl.startsWith("/")) {
        if (!(doc.pages ?? []).some((p) => p.path === e.bookingUrl))
          out.push(`${where}.bookingUrl: no page at ${e.bookingUrl}`);
      } else if (!HTTPS.test(e.bookingUrl))
        out.push(`${where}.bookingUrl: must be a page or an https:// address`);
    }
  }

  function section(where: string, s: SiteSection) {
    switch (s?.kind) {
      case "hero":
        text(`${where}.title`, s.title, SITE_LIMITS.title, true);
        text(`${where}.subtitle`, s.subtitle, SITE_LIMITS.title * 2, false);
        if (s.cta) link(`${where}.cta`, s.cta);
        return;
      case "text":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.body`, s.body, SITE_LIMITS.body, true);
        return;
      case "features":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        if (!Array.isArray(s.items) || s.items.length === 0) out.push(`${where}: add an item`);
        else if (s.items.length > SITE_LIMITS.featureItems)
          out.push(`${where}: at most ${SITE_LIMITS.featureItems} items`);
        for (const [k, it] of (Array.isArray(s.items) ? s.items : []).entries()) {
          text(`${where}.items[${k}].title`, it?.title, SITE_LIMITS.title, true);
          text(`${where}.items[${k}].body`, it?.body, SITE_LIMITS.body / 4, false);
          if (it?.icon !== undefined && it.icon !== null && !isSitePictogram(it.icon))
            out.push(`${where}.items[${k}].icon: choose a pictogram from the list`);
        }
        return;
      case "cta":
        text(`${where}.title`, s.title, SITE_LIMITS.title, true);
        link(`${where}.link`, s.link);
        return;
      case "contact":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.address`, s.address, SITE_LIMITS.title * 2, false);
        if (s.email && !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s.email))
          out.push(`${where}.email: not an email address`);
        if (s.phone && !/^\+?[0-9 ()-]{3,20}$/.test(s.phone))
          out.push(`${where}.phone: not a phone number`);
        if (!s.email && !s.phone && !s.address)
          out.push(`${where}: add an email, phone or address`);
        text(`${where}.city`, s.city, SITE_LIMITS.title, false);
        text(`${where}.region`, s.region, SITE_LIMITS.title, false);
        if (s.postalCode && !/^[A-Za-z0-9 -]{2,12}$/.test(s.postalCode))
          out.push(`${where}.postalCode: not a postal code`);
        country(where, s.country);
        if (s.social !== undefined) {
          if (!Array.isArray(s.social)) out.push(`${where}.social: must be a list`);
          else if (s.social.length > SITE_LIMITS.socialLinks)
            out.push(`${where}.social: at most ${SITE_LIMITS.socialLinks} links`);
          for (const [k, u] of (Array.isArray(s.social) ? s.social : []).entries())
            if (typeof u !== "string" || !HTTPS.test(u) || u.length > SITE_LIMITS.url)
              out.push(`${where}.social[${k}]: must be an https:// address`);
        }
        return;
      case "events":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        if (!Array.isArray(s.items) || s.items.length === 0) out.push(`${where}: add an event`);
        else if (s.items.length > SITE_LIMITS.eventItems)
          out.push(`${where}: at most ${SITE_LIMITS.eventItems} events`);
        for (const [k, e] of (Array.isArray(s.items) ? s.items : []).entries())
          event(`${where}.items[${k}]`, e);
        return;
      default:
        out.push(`${where}: unknown section ${String((s as { kind?: unknown })?.kind)}`);
    }
  }
}
