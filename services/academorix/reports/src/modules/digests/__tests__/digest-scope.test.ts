import { describe, expect, it } from "vitest";

import {
  digestBranchWord,
  digestCarriesCsv,
  digestCovers,
  holdsPath,
  type GrantHolder,
} from "../functions/digest-scope.function";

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

describe("a digest's scope label never names the recipient's wider scope", () => {
  // Lukas's batch-48 review: a branch-only recipient's digest label never shows the root or
  // another branch. `inReach` is loadStore's own team filter (`visible` per team, `whole` =
  // every team visible); the full label over real grants is the Encore case in reports.test.ts.
  const teams = [
    { scopePath: u10, branchName: "Downtown" },
    { scopePath: `${branch1}.u12`, branchName: "Downtown" },
    { scopePath: marina, branchName: "Marina" },
  ];
  const words = (recipient: GrantHolder, viewer: GrantHolder | null) => {
    const covers = digestCovers(recipient, viewer);
    const inReach = teams.filter((t) => covers(t.scopePath));
    return digestBranchWord(
      teams.every((t) => covers(t.scopePath)),
      inReach,
    );
  };
  const narrow = (word: string | null) => {
    expect(word).not.toBeNull();
    expect(word).not.toContain("All branches");
    expect(word).not.toContain("Marina");
    expect(word).not.toContain(academy);
  };

  it("the owner's digest covers every team, so it keeps the engine's All branches", () => {
    expect(words(owner, null)).toBeNull();
  });

  it("a branch-only recipient's digest names only their own branch, once", () => {
    const word = words(branchManager, null);
    narrow(word);
    expect(word).toBe("Downtown");
  });

  it("a narrower caller's preview of the owner's digest names only the caller's branch", () => {
    const word = words(owner, branchManager);
    narrow(word);
    expect(word).toBe("Downtown");
    // and a wider caller previewing the branch manager never widens it
    expect(words(branchManager, owner)).toBe("Downtown");
  });

  it("no team in reach: no branch words at all", () => {
    const word = words(branchManager, { grantedPaths: [branch2] });
    narrow(word);
    expect(word).toBe("");
  });

  it("several covered branches are each named once, sorted", () => {
    expect(
      digestBranchWord(false, [
        { branchName: "Marina" },
        { branchName: "Downtown" },
        { branchName: "Marina" },
      ]),
    ).toBe("Downtown, Marina");
    expect(digestBranchWord(true, [{ branchName: "Downtown" }])).toBeNull();
  });
});
