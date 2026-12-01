import { describe, expect, it } from "vitest";

import { marketingKeys } from "../marketing";
import { themingKeys } from "../theming";
import { websiteKeys } from "../website";

/*
 * The Website editor's feature hooks (sites-builder §3, §7.2): their cache keys sit where the
 * writes that change them already refresh, so no new invalidation is needed and nothing goes
 * stale after a Publish.
 */
describe("Website editor feature hooks", () => {
  it("keeps the 'Shown on the website' answers under marketing (publish, revert, unpublish refresh them)", () => {
    for (const kind of ["team", "plan", "trial", "branch"] as const) {
      expect(websiteKeys.references(kind).slice(0, 1)).toEqual([...marketingKeys.all]);
      expect(websiteKeys.references(kind).at(-1)).toEqual({ kind });
    }
    // One key per kind: a team's chips never read a branch answer.
    expect(websiteKeys.references("team")).not.toEqual(websiteKeys.references("branch"));
  });

  it("keeps the staged brand under theming (a Publish that applies the brand refreshes it)", () => {
    expect(themingKeys.draft[0]).toBe("theming");
    expect(themingKeys.draft).not.toEqual(themingKeys.tenant);
  });
});
