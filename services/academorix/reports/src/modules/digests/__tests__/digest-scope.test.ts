import { describe, expect, it } from "vitest";

import { digestCarriesCsv, digestCovers, holdsPath } from "../functions/digest-scope.function";

/*
 * ACA-3963: `previewReportDigest` needs only `reports.view` and ran over the RECIPIENT's grants,
 * so a view-only member previewing a wider recipient saw that recipient's rows and totals. The
 * preview now covers only the paths both grant sets cover, and the CSV needs both to export.
 * Pure: the endpoint passes this filter to `loadStore`; the Encore cases are in reports.test.ts.
 */

const academy = "t_a";
const branch1 = "t_a.b1";
const branch2 = "t_a.b2";
const u10 = `${branch1}.u10`;
const marina = `${branch2}.marina`;
const otherAcademyTeam = "t_b.b1.u10";

const owner = { grantedPaths: [academy] };
const branchManager = { grantedPaths: [branch1] };

describe("whose grants a digest covers", () => {
  it("a digest sent to the recipient covers their own grants", () => {
    const covers = digestCovers(owner, null);
    expect([u10, marina].map(covers)).toEqual([true, true]);
    const bm = digestCovers(branchManager, null);
    expect([u10, marina].map(bm)).toEqual([true, false]);
  });

  it("a view-only caller previewing a wider recipient sees only their own scope", () => {
    const preview = digestCovers(owner, branchManager);
    expect(preview(u10)).toBe(true);
    expect(preview(marina)).toBe(false);
    expect(preview(academy)).toBe(false);
  });

  it("a wider caller previewing a narrower recipient never widens the digest", () => {
    const preview = digestCovers(branchManager, owner);
    expect([u10, marina].map(preview)).toEqual([true, false]);
  });

  it("a caller with no grant in common sees nothing, and another academy is never covered", () => {
    const branch2Viewer = { grantedPaths: [branch2] };
    const preview = digestCovers(branchManager, branch2Viewer);
    expect([u10, marina].map(preview)).toEqual([false, false]);
    expect(digestCovers(owner, owner)(otherAcademyTeam)).toBe(false);
    expect(holdsPath({ grantedPaths: [] }, u10)).toBe(false);
  });
});

describe("whether a digest carries the CSV", () => {
  it("sending: the schedule asks for it and the recipient may export", () => {
    expect(digestCarriesCsv(true, true, null)).toBe(true);
    expect(digestCarriesCsv(true, false, null)).toBe(false);
    expect(digestCarriesCsv(false, true, null)).toBe(false);
  });

  it("preview: the viewer must be allowed to export too", () => {
    expect(digestCarriesCsv(true, true, true)).toBe(true);
    expect(digestCarriesCsv(true, true, false)).toBe(false);
    expect(digestCarriesCsv(true, false, true)).toBe(false);
  });
});
