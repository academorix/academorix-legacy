// ─────────────────────── academy website images (sites revamp, 14 Nov 2026) ───────────────────────
//
// A picture on an academy website: the hero, a text section's side image, the gallery, and a coach's
// approved official photo. Shape agreed in the revamp's content contract; the marketing service
// stores it in the site document, platform/files keeps the bytes (purpose `site_image`), and the
// public sees only `PublicSiteImage` through `GET /sites/image` (a short-lived signed URL of the
// EXIF-free variant). An image that shows athletes is public only while every tagged athlete has
// photo consent; untagged children are not allowed.

import type { SiteText } from "./site";

/** Who is in a picture, declared by the editor at upload (audited). */
export type SiteImagePeople = "none" | "staff" | "athletes";

export const SITE_IMAGE_PEOPLE = [
  "none",
  "staff",
  "athletes",
] as const satisfies readonly SiteImagePeople[];

/** Widths of the derived variants for a picture on a page (hero, sections, gallery, news). */
export const SITE_IMAGE_CONTENT_WIDTHS = [480, 750, 960, 1600] as const;

/** The small variant for a person's picture drawn as an avatar (a coach's card, a staff row). */
export const SITE_IMAGE_AVATAR_WIDTH = 192;

/**
 * Widths of the derived variants the site may ask for: the avatar width, then the content widths
 * (a page's `srcset` lists `SITE_IMAGE_CONTENT_WIDTHS`; the avatar width is asked for by size).
 */
export const SITE_IMAGE_WIDTHS = [SITE_IMAGE_AVATAR_WIDTH, ...SITE_IMAGE_CONTENT_WIDTHS] as const;

export interface SiteImageFocal {
  /** 0..1 from the start edge. */
  x: number;
  /** 0..1 from the top. */
  y: number;
}

/** A picture as the draft and the published document store it. */
export interface SiteImage {
  /** Opaque per site (`img_…`, or `stf_…` for a coach's official photo): names the stored file. */
  key: string;
  /** Describes the scene in each language; never names a child. */
  alt: SiteText;
  people: SiteImagePeople;
  /** Internal only (never public): the athletes tagged when `people` is "athletes" (`ath_…`). */
  athletes?: string[];
  focal?: SiteImageFocal;
}

/** What leaves the API for a picture. */
export interface PublicSiteImage {
  key: string;
  alt: SiteText;
  width: number;
  height: number;
  focal?: SiteImageFocal;
}

/** `img_` or `stf_` followed by 8 to 40 URL-safe characters. */
export const SITE_IMAGE_KEY = /^(?:img|stf)_[A-Za-z0-9_-]{8,40}$/;

export const isSiteImageKey = (v: unknown): v is string =>
  typeof v === "string" && SITE_IMAGE_KEY.test(v);

/** A derived variant's width (`SITE_IMAGE_WIDTHS`). */
export type SiteImageWidth = (typeof SITE_IMAGE_WIDTHS)[number];

/** True for a width the API serves (exactly one of `SITE_IMAGE_WIDTHS`). */
export const isSiteImageWidth = (v: unknown): v is SiteImageWidth =>
  (SITE_IMAGE_WIDTHS as readonly unknown[]).includes(v);

/** What an academy may upload as a website picture (platform/files purpose `site_image`). */
export const SITE_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

/** At most 10 MB per picture. */
export const SITE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/** A picture no document uses any more is deleted this many days later. */
export const SITE_IMAGE_PURGE_DAYS = 30;

/** At most this many athletes tagged on one picture (= `SITE_V2_LIMITS.imageAthletes`). */
export const SITE_IMAGE_MAX_ATHLETES = 40;

/** `ath_` ids, as people issues them. */
const ATHLETE_ID = /^ath_[A-Za-z0-9]{6,40}$/;

/** The facts the photo rule reads for one athlete (people's answer and the Consent Centre's). */
export interface SiteImageConsentFacts {
  /** People: every linked guardian said yes to photos (none linked = no). */
  photoConsent: boolean;
  /** People's status; an archived athlete is never shown. */
  status: string;
  /** The Consent Centre's latest Photo decision: true yes, false no, null no decision. */
  consentCentrePhoto: boolean | null;
}

/**
 * May this athlete appear in a picture on the academy's public website (content contract §2)?
 * Only with people's photo answer AND an explicit Consent Centre Photo "yes": an explicit no in
 * either place wins, no decision is no, an unknown or archived athlete is no.
 */
export function siteImageAthleteConsent(f: SiteImageConsentFacts | null | undefined): boolean {
  if (!f || f.status === "archived") return false;
  return f.photoConsent === true && f.consentCentrePhoto === true;
}

/** Who is in a picture, as the strictest of every place that declares it. */
export interface SiteImageDeclaration {
  people: SiteImagePeople;
  /** Every athlete tagged anywhere (a set: order is not meaningful). */
  athletes: string[];
}

const RANK: Record<SiteImagePeople, number> = { none: 0, staff: 1, athletes: 2 };

const isPeople = (v: unknown): v is SiteImagePeople =>
  (SITE_IMAGE_PEOPLE as readonly unknown[]).includes(v);

/**
 * The strictest of two declarations (pure): the wider `people` and every athlete either tags. A
 * declaration can only be widened by another, never narrowed, so a document that says "nobody"
 * for a picture registered as a picture of athletes is still treated as one.
 */
export function strictestDeclaration(
  a: SiteImageDeclaration | null | undefined,
  b: SiteImageDeclaration | null | undefined,
): SiteImageDeclaration | null {
  if (!a) return b ? { people: b.people, athletes: [...new Set(b.athletes)] } : null;
  if (!b) return { people: a.people, athletes: [...new Set(a.athletes)] };
  return {
    people: RANK[a.people] >= RANK[b.people] ? a.people : b.people,
    athletes: [...new Set([...a.athletes, ...b.athletes])],
  };
}

/**
 * Every picture anywhere in a value (a site document, draft or published, any shape), by key,
 * with the strictest declaration of all its occurrences (pure). A picture is an object whose `key`
 * is a site image key and whose `people` is a declaration; anything else is ignored. Used for the
 * purge (what a document still uses, a share image included) and for the consent check (every tag of a key counts, hidden
 * occurrences included).
 */
export function siteImageDeclarations(value: unknown): Map<string, SiteImageDeclaration> {
  const out = new Map<string, SiteImageDeclaration>();
  const seen = new Set<object>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 12 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    // A share image (`seo.ogImageKey`) is a use of the picture too: it keeps it from the purge.
    // It declares nobody (publish refuses a picture of people), so it never narrows or widens.
    if (isSiteImageKey(o.ogImageKey) && o.ogImageKey.startsWith("img_"))
      out.set(
        o.ogImageKey,
        strictestDeclaration(out.get(o.ogImageKey), { people: "none", athletes: [] })!,
      );
    if (isSiteImageKey(o.key) && isPeople(o.people)) {
      const tags = Array.isArray(o.athletes)
        ? o.athletes.filter((t): t is string => typeof t === "string")
        : [];
      out.set(o.key, strictestDeclaration(out.get(o.key), { people: o.people, athletes: tags })!);
      return;
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  walk(value, 0);
  return out;
}

/**
 * Whether a picture may be public now (pure): nobody or staff in it, or athletes who are all
 * tagged and all consent. A picture of athletes with no tag (untagged children) or a tag that is
 * not an athlete id is never public.
 */
export function siteImageVisible(
  d: SiteImageDeclaration | null | undefined,
  consents: (athleteId: string) => boolean,
): boolean {
  if (!d || !isPeople(d.people)) return false;
  if (d.people !== "athletes") return d.athletes.length === 0;
  if (d.athletes.length === 0 || d.athletes.length > SITE_IMAGE_MAX_ATHLETES) return false;
  return d.athletes.every((id) => ATHLETE_ID.test(id) && consents(id));
}

/**
 * What an upload's declaration is missing (pure; empty = fine): a picture of athletes tags at least
 * one and at most `SITE_IMAGE_MAX_ATHLETES`, each once and each an athlete id; any other picture
 * tags nobody.
 */
export function siteImageDeclarationProblems(d: { people: unknown; athletes?: unknown }): string[] {
  if (!isPeople(d.people)) return ["Say who is in the picture: nobody, staff or athletes"];
  const tags = d.athletes ?? [];
  if (!Array.isArray(tags)) return ["Tag athletes from your academy's roster"];
  if (d.people !== "athletes") return tags.length ? ["Only a picture of athletes tags anyone"] : [];
  if (tags.length === 0) return ["Tag every athlete in the picture"];
  if (tags.length > SITE_IMAGE_MAX_ATHLETES)
    return [`Tag at most ${SITE_IMAGE_MAX_ATHLETES} athletes`];
  if (tags.some((t) => typeof t !== "string" || !ATHLETE_ID.test(t)))
    return ["Tag athletes from your academy's roster"];
  if (new Set(tags).size !== tags.length) return ["An athlete is tagged twice"];
  return [];
}
