/*
 * Where an academy site's verification marks come from (owner 16 Nov; board VerifiedMarksPublic).
 *
 * The platform decides who is verified; the website only shows the answer. This file is the whole
 * contract between the two: `SiteMarksSource`, one read, typed and small. Marketing's live data
 * reads it through ONE function (`siteMarksOf`, services/academorix/comms/marketing/src/modules/site/services/site-marks.service.ts) and passes
 * what comes back through the domain's `cleanSiteMarks`, so a source can hand over more than it
 * should without any of it reaching a public page.
 *
 * DEFAULT: `NO_MARKS_SOURCE`, which returns no marks. Until the verification service registers a
 * source (`useSiteMarksSource`), no academy site shows a mark; a site never works one out. The only
 * other source in this repo is the non-production stand-in the demo seed fills
 * (services/academorix/comms/marketing/src/modules/site/services/site-marks-demo.service.ts); production never uses it.
 *
 * What a source may say, and nothing else (the exact interface for whoever builds the verification
 * service is in the sites-revamp notes, MARKS-CONTRACT.md):
 *   - the ACADEMY mark: verified now or not, and the day it was last checked (the day the academy's
 *     business, its safeguarding lead and deputy, and every person who works with children were last
 *     confirmed as checked). Never a document, licence number, reference or check result.
 *   - a COACH mark per staff record (`stf_…`): verified now or not.
 * "Identity checked" and "Guardian verified" have no place here: they never appear on a public site.
 */

/** What a source says about one academy. Every field outside this shape is thrown away. */
export interface SiteMarksReading {
  academy: { verified: boolean; checkedOn: string | null };
  /** By the staff ref (`stf_…`); a coach left out has no mark. */
  coaches: Readonly<Record<string, { verified: boolean }>>;
}

export interface SiteMarksSource {
  /**
   * The marks of `tenantId` now. `coachRefs` are the staff refs of the coaches the site shows (read
   * only these). Tenant from the host's academy, never from a request. Throw or return null for
   * "unknown": the site then shows no mark (an unreadable source never makes a mark up).
   */
  read(q: { tenantId: string; coachRefs: readonly string[] }): Promise<SiteMarksReading | null>;
}

/** The default: no marks at all. */
export const NO_MARKS_SOURCE: SiteMarksSource = { read: async () => null };

let current: SiteMarksSource = NO_MARKS_SOURCE;

/** The registered source (`NO_MARKS_SOURCE` until one is registered). */
export const siteMarksSource = (): SiteMarksSource => current;

/** Register the platform's verification source (the verification service's client wrapper). */
export function useSiteMarksSource(source: SiteMarksSource): void {
  current = source;
}

/** Back to the default (tests). */
export const resetSiteMarksSource = (): void => {
  current = NO_MARKS_SOURCE;
};
