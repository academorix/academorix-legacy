/*
 * The verification marks an academy's own site shows (owner 16 Nov; board VerifiedMarksPublic,
 * "What a family sees of a mark"). On an academy site only two marks ever appear:
 *
 *   - Verified academy: a chip beside the academy's name in the header and the footer, on every
 *     page, and on the Coaches page above its title with the date it was last checked
 *     (`academy`; `/sites/resolve` carries it as `academyMark` so every page reads it, the live
 *     data carries it in `marks`), and
 *   - Verified coach: the mark on a coach's official photo and a chip on the card (`coaches`, by
 *     the coach's public key, the same `SiteLiveItem.key` the coaches section carries).
 *
 * "Identity checked" and "Guardian verified" NEVER leave the platform for a public site, and no
 * document, licence number, reference or check result ever does: the shape below has room for the
 * mark and its date, and `cleanSiteMarks` throws everything else away. The SERVER decides every
 * mark (marketing reads them from the platform's verification source); a site never computes one.
 */

/** The academy's mark: verified now or not, and the day it was last checked (verified only). */
export interface SiteAcademyMark {
  verified: boolean;
  /** `YYYY-MM-DD` in the academy's zone, or null (never set for an academy that is not verified). */
  checkedOn: string | null;
}

/** A coach's mark: verified now or not. Nothing else about the check. */
export interface SiteCoachMark {
  verified: boolean;
}

/** `SiteLiveData.marks`: absent = the server has no mark to show, and the site draws none. */
export interface SiteMarks {
  academy: SiteAcademyMark;
  /** By the coach's public key (`SiteLiveItem.key`); a coach with no entry has no mark. */
  coaches: Record<string, SiteCoachMark>;
}

/** The fields a mark may carry (the whole list: a test pins it). */
export const SITE_MARK_FIELDS = {
  marks: ["academy", "coaches"],
  academy: ["verified", "checkedOn"],
  coach: ["verified"],
} as const;

/** Coaches a coaches section holds at most (marketing's `MAX_COACHES` per section, several sections). */
export const SITE_MARKS_MAX_COACHES = 200;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A coach's public key: `publicKey` in marketing (12 base64url characters). */
const COACH_KEY = /^[A-Za-z0-9_-]{12}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A real calendar day as `YYYY-MM-DD`. */
export function isSiteMarkDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const extra = (where: string, o: Record<string, unknown>, allowed: readonly string[]): string[] =>
  Object.keys(o)
    .filter((k) => !allowed.includes(k))
    .map((k) => `${where}.${k} is not a public mark field`);

/**
 * Every problem with a marks value, as paths (empty = fine). Strict: a field outside
 * `SITE_MARK_FIELDS` is a problem, so nothing else can ride along.
 */
export function siteMarksProblems(v: unknown): string[] {
  if (!isRecord(v)) return ["marks must be an object"];
  const out = extra("marks", v, SITE_MARK_FIELDS.marks);
  const a = v.academy;
  if (!isRecord(a)) out.push("marks.academy must be an object");
  else {
    out.push(...extra("marks.academy", a, SITE_MARK_FIELDS.academy));
    if (typeof a.verified !== "boolean") out.push("marks.academy.verified must be true or false");
    if (a.checkedOn !== null && !isSiteMarkDay(a.checkedOn))
      out.push("marks.academy.checkedOn must be YYYY-MM-DD or null");
    if (a.verified !== true && a.checkedOn != null)
      out.push("marks.academy.checkedOn is only set for a verified academy");
  }
  const c = v.coaches;
  if (!isRecord(c)) out.push("marks.coaches must be an object");
  else {
    const keys = Object.keys(c);
    if (keys.length > SITE_MARKS_MAX_COACHES) out.push("marks.coaches holds too many coaches");
    for (const k of keys) {
      const m = c[k];
      if (!COACH_KEY.test(k)) out.push(`marks.coaches.${k.slice(0, 20)} is not a coach key`);
      else if (!isRecord(m)) out.push(`marks.coaches.${k} must be an object`);
      else {
        out.push(...extra(`marks.coaches.${k}`, m, SITE_MARK_FIELDS.coach));
        if (typeof m.verified !== "boolean")
          out.push(`marks.coaches.${k}.verified must be true or false`);
      }
    }
  }
  return out;
}

/**
 * The public projection of whatever a verification source returned: only the mark and its date
 * survive (every other field, key or value is dropped), a malformed part reads as "no mark", and
 * an academy that is not verified carries no date. Returns null when there is nothing to show
 * (not verified, no verified coach): the site then draws no mark at all.
 */
export function cleanSiteMarks(raw: unknown): SiteMarks | null {
  if (!isRecord(raw)) return null;
  const a = isRecord(raw.academy) ? raw.academy : {};
  const verified = a.verified === true;
  const checkedOn = verified && isSiteMarkDay(a.checkedOn) ? a.checkedOn : null;
  const coaches: Record<string, SiteCoachMark> = {};
  const src = isRecord(raw.coaches) ? raw.coaches : {};
  for (const k of Object.keys(src).slice(0, SITE_MARKS_MAX_COACHES * 2)) {
    const m = src[k];
    if (
      COACH_KEY.test(k) &&
      isRecord(m) &&
      m.verified === true &&
      Object.keys(coaches).length < SITE_MARKS_MAX_COACHES
    )
      coaches[k] = { verified: true };
  }
  if (!verified && !Object.keys(coaches).length) return null;
  return { academy: { verified, checkedOn }, coaches };
}

/**
 * The academy's mark as `/sites/resolve` carries it (`academyMark`, every page's header and
 * footer): only a verified academy has one, with the day it was last checked. Anything else (not
 * verified, malformed, unknown) is null and the site draws no chip; every other field is dropped.
 */
export function cleanAcademyMark(raw: unknown): SiteAcademyMark | null {
  if (!isRecord(raw) || raw.verified !== true) return null;
  return { verified: true, checkedOn: isSiteMarkDay(raw.checkedOn) ? raw.checkedOn : null };
}
