import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { facilityKeys } from "../facilities";

/*
 * ACA-183: the facilities reads and plain writes are generated. Every read sits under
 * "facilities"; a write refreshes it and still the schedule, admin, commerce, orders and audit
 * roots the hand-written write refreshed (a member hire creates an order).
 */

const E = endpointSpecs.facilities;
const src = readFileSync(new URL("../facilities.tsx", import.meta.url), "utf8");

describe("generated facilities hooks", () => {
  it("every read sits under the facilities root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(11);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("facilities");
  });

  it("every write refreshes facilities and the roots a booking touches", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(16);
    for (const w of writes)
      expect(invalidationKeys(w)).toEqual([
        ["facilities"],
        ["schedule"],
        ["admin"],
        ["commerce"],
        ["orders"],
        ["audit"],
      ]);
  });

  it("facilityKeys are the generated keys or sit under the same root", () => {
    expect(facilityKeys.list()).toEqual(endpointKey(E.facilitiesFor, {}));
    expect(facilityKeys.day("2026-11-29", "scp_1")).toEqual(
      endpointKey(E.facilityDayFor, { date: "2026-11-29", branchScopeId: "scp_1" }),
    );
    expect(facilityKeys.venueModel("res_1", true)).toEqual(
      endpointKey(E.venueModelFor, { venueId: "res_1", draft: true }),
    );
    for (const key of [facilityKeys.preview(null), facilityKeys.venueLive("res_1", "now")])
      expect(key[0]).toBe("facilities");
  });

  it("the hand file keeps the previews, the imagery and the live poll, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    // + the venue tour and the camera plan: no endpoint registry entry yet (G7 in
    // hand-written-hooks.registry.ts);
    // stale since the structure transplant b7bd9e3c13 merged development's hooks
    expect(src.match(/useQuery\(/g)?.length).toBe(6);
    expect(src).not.toContain("useMutation(");
  });

  it("the venue draft from text is a generated write that refreshes nothing it did not change", () => {
    const draft = endpointSpecs.venueDraft.draftVenueFromText;
    // a resource with no read: the Assistant's draft is metered once per key and saves nothing
    expect(invalidationKeys(draft)).toEqual([["venueDraft"]]);
    expect(Object.values(endpointSpecs.venueDraft)).toEqual([draft]);
    expect(src).toContain("useDraftVenueFromTextMutation as useDraftVenueFromText");
  });
});
