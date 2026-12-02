import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys, type EndpointSpec } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { enrollmentKeys } from "../enrollment";

/*
 * D5: the enrollment hooks are generated. These tests pin what a stale offer depends on: every
 * write refreshes the same ten roots the hand-written list refreshed, and every read keeps its
 * place under the "enrollment" root (the polling is in generated/hooks/enrollment.ts).
 */

const E = endpointSpecs.enrollment;

const WRITES = [
  "updateLead",
  "moveLead",
  "logLeadActivity",
  "messageLeads",
  "bookTrial",
  "recordTrial",
  "submitRegistration",
  "decideRegistration",
  "joinWaitlist",
  "removeFromWaitlist",
  "sendOffer",
  "runWaitlist",
  "withdrawOffer",
  "extendOffer",
  "respondOffer",
] as const;

const ROOTS = [
  "enrollment",
  "admin",
  "athlete",
  "team",
  "myTeams",
  "family",
  "invoices",
  "invoice",
  "commerce",
  "audit",
];

describe("enrollment hooks (D5)", () => {
  it("refreshes the same ten roots after every write, in the same order", () => {
    for (const name of WRITES) {
      const spec = E[name];
      expect(invalidationKeys(spec), name).toEqual(ROOTS.map((r) => [r]));
      expect(spec.idempotent, name).toBe(true);
    }
  });

  it("keeps every read under the enrollment root, like the hand-written keys", () => {
    const reads = [
      [E.adminLeads, "leads"],
      [E.leadDetail, "lead"],
      [E.trialSessions, "trialSessions"],
      [E.adminRegistrations, "registrations"],
      [E.registrationDetail, "registration"],
      [E.waitlistBoard, "waitlist"],
      [E.adminOffers, "offers"],
      [E.familyEnrollment, "family"],
      [E.registrationOptions, "registrationOptions"],
    ] as const;
    for (const [spec, name] of reads) {
      expect(endpointKey(spec, {}).slice(0, 2)).toEqual(["enrollment", name]);
      expect((spec as EndpointSpec).invalidates).toBeUndefined();
    }
    // the exported key helper still starts where the generated reads do
    expect(enrollmentKeys.leads()[0]).toBe("enrollment");
  });

  it("never marks an enrollment read as never-cached (no special-category data here)", () => {
    for (const spec of Object.values(E) as EndpointSpec[])
      expect(spec.specialCategory).toBeUndefined();
  });
});
