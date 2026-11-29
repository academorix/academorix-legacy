import { describe, expect, it } from "vitest";

import {
  SITE_MARK_FIELDS,
  SITE_MARKS_MAX_COACHES,
  cleanAcademyMark,
  cleanSiteMarks,
  isSiteMarkDay,
  siteMarksProblems,
  type SiteMarks,
} from "../site-marks";

/*
 * The marks an academy site shows (board VerifiedMarksPublic): the mark and a date, nothing else.
 * A test pins the whole field list so no document, licence, reference or check result can ride
 * along, and "Identity checked" / "Guardian verified" have no place in the shape at all.
 */

const A = "AAAAAAAAAAAA";
const B = "BBBBBBBBBBBB";

const good: SiteMarks = {
  academy: { verified: true, checkedOn: "2026-11-10" },
  coaches: { [A]: { verified: true }, [B]: { verified: false } },
};

describe("site marks shape", () => {
  it("accepts the mark and its date", () => {
    expect(siteMarksProblems(good)).toEqual([]);
    expect(
      siteMarksProblems({ academy: { verified: false, checkedOn: null }, coaches: {} }),
    ).toEqual([]);
  });

  it("pins the whole field list: the academy has two fields, a coach has one", () => {
    expect(SITE_MARK_FIELDS).toEqual({
      marks: ["academy", "coaches"],
      academy: ["verified", "checkedOn"],
      coach: ["verified"],
    });
  });

  it("nothing else can be added, at any level", () => {
    const bad = (m: unknown) => siteMarksProblems(m).length > 0;
    expect(bad({ ...good, identityChecked: true })).toBe(true);
    expect(bad({ ...good, guardianVerified: true })).toBe(true);
    expect(bad({ ...good, academy: { ...good.academy, licence: "TL-123456" } })).toBe(true);
    expect(bad({ ...good, academy: { ...good.academy, checkResult: "pass" } })).toBe(true);
    expect(bad({ ...good, coaches: { [A]: { verified: true, reference: "R-1" } } })).toBe(true);
    expect(bad({ ...good, coaches: { [A]: { verified: true, checkedOn: "2026-11-10" } } })).toBe(
      true,
    );
    expect(bad({ ...good, coaches: { stf_AAAAAAAAAAAA: { verified: true } } })).toBe(true);
  });

  it("rejects wrong types, bad dates, a date on an unverified academy, and too many coaches", () => {
    expect(siteMarksProblems(null)).not.toEqual([]);
    expect(
      siteMarksProblems({ academy: { verified: "yes", checkedOn: null }, coaches: {} }),
    ).not.toEqual([]);
    expect(
      siteMarksProblems({ academy: { verified: true, checkedOn: "10 Nov" }, coaches: {} }),
    ).not.toEqual([]);
    expect(
      siteMarksProblems({ academy: { verified: true, checkedOn: "2026-02-31" }, coaches: {} }),
    ).not.toEqual([]);
    expect(
      siteMarksProblems({ academy: { verified: false, checkedOn: "2026-11-10" }, coaches: {} }),
    ).not.toEqual([]);
    const many = Object.fromEntries(
      Array.from({ length: SITE_MARKS_MAX_COACHES + 1 }, (_, i) => [
        `k${String(i).padStart(11, "0")}`,
        { verified: true },
      ]),
    );
    expect(siteMarksProblems({ ...good, coaches: many })).not.toEqual([]);
    expect(isSiteMarkDay("2026-11-10")).toBe(true);
    expect(isSiteMarkDay("2026-13-10")).toBe(false);
  });
});

describe("cleanSiteMarks", () => {
  it("keeps the mark and the date, drops every other field and every unverified coach", () => {
    const out = cleanSiteMarks({
      academy: {
        verified: true,
        checkedOn: "2026-11-10",
        licence: "TL-123456",
        identityChecked: true,
        bank: "AE070331234567890123456",
      },
      coaches: {
        [A]: { verified: true, reference: "R-1", guardianVerified: true },
        [B]: { verified: false },
        stf_AAAAAAAAAAAA: { verified: true },
      },
      documents: ["licence.pdf"],
    });
    expect(out).toEqual({
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: { [A]: { verified: true } },
    });
    expect(siteMarksProblems(out)).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/licence|identity|guardian|bank|reference|documents/i);
  });

  it("an unverified academy carries no date; nothing to show reads as null", () => {
    expect(
      cleanSiteMarks({
        academy: { verified: false, checkedOn: "2026-11-10" },
        coaches: { [A]: { verified: true } },
      }),
    ).toEqual({
      academy: { verified: false, checkedOn: null },
      coaches: { [A]: { verified: true } },
    });
    expect(
      cleanSiteMarks({ academy: { verified: false, checkedOn: null }, coaches: {} }),
    ).toBeNull();
    expect(cleanSiteMarks(undefined)).toBeNull();
    expect(cleanSiteMarks("verified")).toBeNull();
    expect(
      cleanSiteMarks({ academy: { verified: true, checkedOn: "not a day" }, coaches: 5 }),
    ).toEqual({
      academy: { verified: true, checkedOn: null },
      coaches: {},
    });
  });
});

describe("the academy's mark for every page (`/sites/resolve`)", () => {
  it("only a verified academy has one, with its day; every other field is dropped", () => {
    expect(
      cleanAcademyMark({ verified: true, checkedOn: "2026-11-10", licence: "TL-1", extra: 1 }),
    ).toEqual({ verified: true, checkedOn: "2026-11-10" });
    expect(cleanAcademyMark({ verified: true, checkedOn: "10 Nov" })).toEqual({
      verified: true,
      checkedOn: null,
    });
  });

  it("not verified, malformed or unknown is no mark", () => {
    expect(cleanAcademyMark({ verified: false, checkedOn: "2026-11-10" })).toBeNull();
    expect(cleanAcademyMark({ verified: "true" })).toBeNull();
    expect(cleanAcademyMark(null)).toBeNull();
    expect(cleanAcademyMark("verified")).toBeNull();
    expect(cleanAcademyMark(undefined)).toBeNull();
  });
});
