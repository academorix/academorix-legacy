import {
  cleanAcademyMark,
  cleanSiteMarks,
  SITE_MARKS_MAX_COACHES,
  type SiteAcademyMark,
  type SiteMarks,
} from "@academorix/domain";
import { warn } from "encore.dev/log";

import { envConfig } from "../../../../../../lib/env-config";
import {
  NO_MARKS_SOURCE,
  siteMarksSource,
  type SiteMarksSource,
} from "../../../../../../lib/site-marks-source";
import { demoMarksSource } from "./site-marks-demo";

/*
 * The verification marks in an academy site's live data (owner 16 Nov; board VerifiedMarksPublic).
 * ONE reader, `siteMarksOf`, is the only way marks reach `/sites/data`:
 *
 *   - It asks the platform's verification source (`SiteMarksSource`, services/lib/site-marks-source.ts)
 *     for the academy's mark and the marks of the coaches the site shows. The default source says
 *     nothing, so no site shows a mark until the verification service registers one; outside
 *     production the demo seed's stand-in answers instead (./site-marks-demo.ts).
 *   - Whatever comes back goes through the domain's `cleanSiteMarks`: the mark and its date survive,
 *     every other field is thrown away. "Identity checked" and "Guardian verified" have no field to
 *     travel in. No document, licence number, reference or check result is ever read or kept here.
 *   - Coaches come back by the staff ref and leave by the site's public key (`SiteLiveItem.key`), so
 *     no staff id reaches the public. A coach shows a mark only when the coach is shown at all (their
 *     own yes, site-coaches.ts): only shown coaches are asked about.
 *   - Any doubt (a source that throws, a malformed answer) is no mark: a mark is never made up, and
 *     never carried over from an earlier answer.
 *
 * Tenant from the host's academy (the caller passes it), never from a request. The result is part of
 * the cached live data (at most 120 s), so a revoked mark leaves the site within two minutes.
 */

/** One shown coach: the staff ref the source knows and the public key the site carries. */
export interface MarkedCoach {
  ref: string;
  key: string;
}

/**
 * The source in use: a registered platform source, else (outside production) the demo stand-in, else
 * the default that returns no marks.
 */
export function marksSourceInUse(): SiteMarksSource {
  const registered = siteMarksSource();
  if (registered !== NO_MARKS_SOURCE) return registered;
  return envConfig().name === "production" ? NO_MARKS_SOURCE : demoMarksSource;
}

/**
 * The marks to show for `tenantId` and the coaches its site shows (`coachKeys`: each coach's staff
 * ref and public key), or null when there is nothing to show. Never throws.
 */
export async function siteMarksOf(
  tenantId: string,
  coachKeys: readonly MarkedCoach[],
  source: SiteMarksSource = marksSourceInUse(),
): Promise<SiteMarks | null> {
  const coaches = coachKeys.slice(0, SITE_MARKS_MAX_COACHES);
  try {
    const reading = await source.read({ tenantId, coachRefs: coaches.map((c) => c.ref) });
    if (!reading || typeof reading !== "object") return null;
    const byKey: Record<string, { verified: boolean }> = {};
    for (const c of coaches) {
      const m = reading.coaches?.[c.ref];
      if (m && m.verified === true) byKey[c.key] = { verified: true };
    }
    return cleanSiteMarks({ academy: reading.academy, coaches: byKey });
  } catch (e) {
    warn("site marks: source unreadable", { code: (e as { code?: string }).code ?? "unknown" });
    return null;
  }
}

/**
 * The academy's mark for `/sites/resolve` (every page's header and footer chip): only a verified
 * academy has one, with the day it was last checked. Same reader, same clean-up, same "any doubt
 * is no mark"; no coach is asked about. Null = the site draws no chip.
 */
export async function academyMarkOf(
  tenantId: string,
  source: SiteMarksSource = marksSourceInUse(),
): Promise<SiteAcademyMark | null> {
  const marks = await siteMarksOf(tenantId, [], source);
  return cleanAcademyMark(marks?.academy);
}

/**
 * Whether the coach (staff ref `ref`, public key `key`) wears the Verified coach mark now (a news
 * post's author). One coach is asked about; false on any doubt.
 */
export async function coachVerified(
  tenantId: string,
  ref: string,
  key: string,
  source: SiteMarksSource = marksSourceInUse(),
): Promise<boolean> {
  const marks = await siteMarksOf(tenantId, [{ ref, key }], source);
  return marks?.coaches[key]?.verified === true;
}
