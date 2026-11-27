import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { guard } from "../../lib/errors";
import { VerificationCaseRow, VerificationConsentRow, VerificationPartyRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The "Verified" rule for an academy's public website, and the read the website asks it through
 * (SITE-T34, ACA-1045; owner 16 Nov, board VerifiedMarksPublic; CTO decision 26 Nov, final):
 *
 *   A mark shows only when this service answers "verified NOW": the deciding case is verified, its
 *   verification day is not in the future, it has not expired and it has not been revoked. Any
 *   doubt is no mark (fail closed): an unknown academy, a malformed id, a staff record that is not
 *   an active member, a case with no verification day, an unreadable row.
 *
 * Revoked means any of: a newer decision on the same subject that is not "verified" (rejected,
 * expired or cancelled after the verification); every consent the case had was withdrawn; for the
 * academy, a required person (authorised representative, ultimate owner) whose own check no longer
 * stands. A case still in progress (a re-check under way) does not take a standing mark away.
 *
 * What the answer carries, and nothing else (the website's `SiteMarksSource` contract,
 * services/lib/site-marks-source.ts on the sites revamp):
 *   - the ACADEMY mark: verified now or not, and the day its business check was confirmed;
 *   - a COACH mark per staff ref (`stf_…`) asked about, present only when verified now.
 * Never a document, licence number, reference, reason, provider name or check result; no user id
 * leaves (staff refs in, staff refs out). "Identity checked" and "Guardian verified" are not marks:
 * a guardian step-up never makes anyone verified here.
 *
 * Internal only (`expose: false`), no session: the public website asks for the academy its host
 * resolved to, the way `identity.verifiedUsers` is asked. The tenant is never a visitor's input.
 */

/** Statuses that decide a case (a newer one of these replaces an older decision). */
const DECIDED: ReadonlySet<string> = new Set(["verified", "rejected", "expired", "cancelled"]);

/** Purposes that make a person a verified coach: checks of people who work at the academy. */
export const COACH_MARK_PURPOSES: readonly string[] = ["staff_onboarding", "tenant_admin"];

/** The academy's business check (KYB). */
export const ACADEMY_MARK_PURPOSE = "business_payouts";

/** Coaches one read may ask about (the site shows at most this many; tenancy's own cap). */
export const SITE_MARKS_MAX_COACHES = 50;

/** One case as the rule sees it. */
export interface MarkCase {
  status: string;
  verifiedAt: Date | null;
  expiresAt: Date | null;
  /** When the case last changed: for a decided case, the time of its decision. */
  updatedAt: Date;
  /** The case had consents and every one of them was withdrawn. */
  consentWithdrawn: boolean;
}

const validDate = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

/** Whether this one case stands verified at `now`. False on any doubt. */
export function standsVerified(c: MarkCase | null | undefined, now: Date): boolean {
  if (!c || c.status !== "verified" || c.consentWithdrawn !== false) return false;
  if (!validDate(c.verifiedAt) || c.verifiedAt > now) return false;
  if (c.expiresAt !== null && (!validDate(c.expiresAt) || c.expiresAt <= now)) return false;
  return true;
}

/**
 * The day one subject's mark rests on, or null: the subject's LATEST decided case decides, and it
 * must stand verified now. An older verified case never outlives a newer rejection or cancellation.
 */
export function verifiedNow(cases: readonly MarkCase[], now: Date): Date | null {
  let latest: MarkCase | null = null;
  for (const c of cases) {
    if (!DECIDED.has(c.status) || !validDate(c.updatedAt)) continue;
    if (!latest || c.updatedAt > latest.updatedAt) latest = c;
  }
  return latest && standsVerified(latest, now) ? latest.verifiedAt : null;
}

/**
 * The academy's mark: its business check stands verified now AND every required person's own
 * check stands too (`required`: the linked case of each required party, null when none is linked).
 * Answers the day of the business check (`YYYY-MM-DD`, UTC), or null for no mark.
 */
export function academyMark(
  business: readonly MarkCase[],
  required: readonly (MarkCase | null)[],
  now: Date,
): string | null {
  const day = verifiedNow(business, now);
  if (!day) return null;
  if (!required.every((c) => standsVerified(c, now))) return null;
  return day.toISOString().slice(0, 10);
}

export interface SiteMarksRequest {
  /** The academy the website's host resolved to (ten_…). */
  tenantId: string;
  /** Staff refs (stf_…) of the coaches the site shows; at most SITE_MARKS_MAX_COACHES are read. */
  coachRefs: string[];
}

export interface SiteMarksResponse {
  academy: { verified: boolean; checkedOn: string | null };
  /** By staff ref; only coaches verified now are present. */
  coaches: Record<string, { verified: boolean }>;
}

const NO_ACADEMY_MARK = { verified: false, checkedOn: null } as const;

/**
 * `POST /internal/verification/site-marks` — the marks an academy's public website may show now,
 * by the rule above. Internal; the caller passes the academy its host resolved to.
 */
export const siteMarks = api(
  { expose: false, method: "POST", path: "/internal/verification/site-marks" },
  async (req: SiteMarksRequest): Promise<SiteMarksResponse> =>
    guard(async () => {
      // Not an academy id: no marks (fail closed), and nothing said about whether it exists.
      if (!tryFromPublicId("tenant", req.tenantId))
        return { academy: { ...NO_ACADEMY_MARK }, coaches: {} };
      const refs = [...new Set(req.coachRefs ?? [])].slice(0, SITE_MARKS_MAX_COACHES);
      // Staff ref -> member: active staff with an account only (tenancy's own check, per academy).
      const staff = refs.length
        ? (await tenancy.siteStaff({ tenantId: req.tenantId, refs })).staff
        : [];
      const userIds = [...new Set(staff.map((s) => s.userId))];
      const now = new Date();

      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const business = await em.find(VerificationCaseRow, {
          subjectKind: "organization",
          purpose: ACADEMY_MARK_PURPOSE,
        });
        const people = userIds.length
          ? await em.find(VerificationCaseRow, {
              subjectKind: "individual",
              purpose: { $in: [...COACH_MARK_PURPOSES] },
              subjectUserId: { $in: userIds as never[] },
            })
          : [];
        // The required persons of the business case that decides (the latest decided one).
        const deciding = [...business]
          .filter((c) => DECIDED.has(c.status))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
        const parties = deciding
          ? await em.find(VerificationPartyRow, { caseId: deciding.id as never, required: true })
          : [];
        const linkedIds = parties.flatMap((p) =>
          p.linkedCaseId ? [p.linkedCaseId as string] : [],
        );
        const linked = linkedIds.length
          ? await em.find(VerificationCaseRow, { id: { $in: linkedIds as never[] } })
          : [];

        const caseIds = [...business, ...people, ...linked].map((c) => c.id as string);
        const consents = caseIds.length
          ? await em.find(VerificationConsentRow, { caseId: { $in: caseIds as never[] } })
          : [];
        const withdrawn = (id: string): boolean => {
          const mine = consents.filter((c) => (c.caseId as string) === id);
          return mine.length > 0 && mine.every((c) => c.withdrawnAt !== null);
        };
        const asMark = (c: (typeof business)[number]): MarkCase => ({
          status: c.status,
          verifiedAt: c.verifiedAt ?? null,
          expiresAt: c.expiresAt ?? null,
          updatedAt: c.updatedAt,
          consentWithdrawn: withdrawn(c.id as string),
        });

        const linkedById = new Map(linked.map((c) => [c.id as string, asMark(c)]));
        const required = parties.map((p) =>
          p.linkedCaseId ? (linkedById.get(p.linkedCaseId as string) ?? null) : null,
        );
        const checkedOn = academyMark(business.map(asMark), required, now);

        const coaches: Record<string, { verified: boolean }> = {};
        for (const s of staff) {
          if (!refs.includes(s.ref)) continue;
          const own = people.filter((c) => (c.subjectUserId as string | null) === s.userId);
          if (verifiedNow(own.map(asMark), now)) coaches[s.ref] = { verified: true };
        }
        return {
          academy: checkedOn ? { verified: true, checkedOn } : { ...NO_ACADEMY_MARK },
          coaches,
        };
      });
    }),
);
