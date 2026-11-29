import { describe, expect, it } from "vitest";

import { careWorld, giveFamilyConsent } from "../../../../care/safety/src/__tests__/test-world";
import { familyConsented } from "../modules/wearables/services/family-consent.service";

/*
 * First-use family consent (owner decision of 27 Nov 2026; round-1 review D5): the real call from
 * wearables to safety's ledger, with no test answer set (this file never calls
 * `setFamilyConsentForTests`). The other wearables suites set the answer through their world because
 * safety does not know those athletes; here safety's own care world has the child and the guardian.
 */

describe("wearables ask safety's family consent ledger", () => {
  it("a child is held back until their guardian consents, then let through", async () => {
    const w = await careWorld("wfs");
    const adam = w.u10.athletes.at(0);
    if (!adam) throw new Error("setup: the care world has Adam");
    // The system caller wearables uses for imports and jobs, and the coach's own session.
    expect([...(await familyConsented(w.tenantId, [adam]))]).toEqual([]);
    expect([...(await familyConsented(w.tenantId, [adam], w.coach))]).toEqual([]);
    await giveFamilyConsent(w.guardian);
    expect([...(await familyConsented(w.tenantId, [adam]))]).toEqual([adam]);
    expect([...(await familyConsented(w.tenantId, [adam], w.coach))]).toEqual([adam]);
  });

  it("an athlete safety doesn't know in the academy is never let through", async () => {
    const w = await careWorld("wfu");
    const other = await careWorld("wfv");
    const theirs = other.u10.athletes.at(0);
    if (!theirs) throw new Error("setup: the other care world has Adam");
    await giveFamilyConsent(other.guardian);
    // Asked in another academy, the consent given there counts for nothing.
    expect([...(await familyConsented(w.tenantId, [theirs]))]).toEqual([]);
    expect([...(await familyConsented(other.tenantId, [theirs]))]).toEqual([theirs]);
  });
});
