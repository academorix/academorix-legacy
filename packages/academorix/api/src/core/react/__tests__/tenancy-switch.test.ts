import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { resetAcademyReads, tenancyKeys } from "../tenancy";

/*
 * ACA-183: the tenant switch is the generated write (`useSwitchTenantMutation`) with a typed
 * `onSuccess` that resets the cache. Nothing read in the previous academy may show in the next
 * one, not even while it refetches, so every academy read is reset (data dropped), never merely
 * invalidated (which keeps the old data on screen until the refetch lands).
 */

describe("switching academy", () => {
  it("the write refreshes the tenancy reads; the reset of the rest is the screen's callback", () => {
    expect(invalidationKeys(endpointSpecs.tenancy.switchTenant)).toEqual([["tenancy"]]);
  });

  it("drops what the previous academy showed, keeps the person, and puts in the new snapshot", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["athletes", "list", {}], ["old academy athlete"]);
    qc.setQueryData(["admin", "overview", {}], { academy: "old" });
    qc.setQueryData(["me", "profile", {}], { name: "Sam" });
    qc.setQueryData(tenancyKeys.snapshot, { tenant: { id: "old" } });

    await resetAcademyReads(qc, { tenant: { id: "new" } });

    expect(qc.getQueryData(["athletes", "list", {}])).toBeUndefined();
    expect(qc.getQueryData(["admin", "overview", {}])).toBeUndefined();
    // the person is the same in every academy: kept, and marked stale to refresh in place
    expect(qc.getQueryData(["me", "profile", {}])).toEqual({ name: "Sam" });
    expect(qc.getQueryState(["me", "profile", {}])?.isInvalidated).toBe(true);
    expect(qc.getQueryData(tenancyKeys.snapshot)).toEqual({ tenant: { id: "new" } });
  });

  it("cancels what the previous academy still had in flight, so a late answer cannot land", async () => {
    const qc = new QueryClient();
    let resolve: (v: string) => void = () => undefined;
    const late = qc.fetchQuery({
      queryKey: ["athletes", "list", {}],
      queryFn: () =>
        new Promise<string>((r) => {
          resolve = r;
        }),
    });
    late.catch(() => undefined);

    await resetAcademyReads(qc, { tenant: { id: "new" } });
    resolve("old academy athlete");
    await late.catch(() => undefined);

    expect(qc.getQueryData(["athletes", "list", {}])).toBeUndefined();
  });
});
