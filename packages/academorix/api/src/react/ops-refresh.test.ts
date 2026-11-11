import { describe, expect, it } from "vitest";

import { invalidationKeys, type EndpointSpec } from "../endpoint-registry";
import { opsWriteRefreshes, supportKeys } from "./support";

/*
 * What each ops-console write refreshes (owner review 2026-11-11: stale state after an action).
 * Every one of these writes lands in the operator trail, so the trail list must refetch too.
 */

const trail = ["opsTrail"];
/** The trail list's key prefix, as the generated hooks build it (`invalidates: ["opsTrail"]`). */
const trailWrite: EndpointSpec = {
  resource: "opsTrail",
  op: "action",
  method: "POST",
  invalidates: ["opsTrail"],
};
const trailPrefix = invalidationKeys(trailWrite)[0];

describe("opsWriteRefreshes", () => {
  it("uses the trail list's own key prefix", () => {
    expect(trailPrefix).toEqual(trail);
  });

  it("an account action refreshes the academy, the lists, the leads and the trail", () => {
    expect(opsWriteRefreshes("tenantAction", "ten_1")).toEqual([
      supportKeys.operatorTenant("ten_1"),
      supportKeys.operatorTenants,
      supportKeys.operatorSubscriptions,
      supportKeys.operatorLeads,
      trail,
    ]);
  });

  it("suspend / reinstate refreshes the list, the academy and the trail", () => {
    expect(opsWriteRefreshes("suspend", "ten_1")).toEqual([
      supportKeys.operatorTenants,
      supportKeys.operatorTenant("ten_1"),
      trail,
    ]);
  });

  it("a platform-wide flag or banner refreshes its screen, health and the trail", () => {
    expect(opsWriteRefreshes("globalFlag")).toEqual([supportKeys.operatorFlags, trail]);
    expect(opsWriteRefreshes("announcement")).toEqual([
      supportKeys.operatorAnnouncement,
      supportKeys.operatorHealth,
      trail,
    ]);
  });

  it("every ops write refreshes the trail", () => {
    for (const w of ["tenantAction", "suspend", "globalFlag", "announcement"] as const)
      expect(opsWriteRefreshes(w, "ten_1")).toContainEqual(trail);
  });
});
