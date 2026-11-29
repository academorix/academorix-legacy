import { newPublicId } from "@academorix/db";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, testSlug } from "../../../../lib/testing";

/*
 * Test world for planner: one academy with an owner, an admin, a branch manager (reads only), a coach (cannot even
 * read), and a platform operator acting on behalf of the owner. Authentication data is built by the server itself, as
 * the other services' tests do; no real tenant is needed because plans reference none. Tests only; never imported by
 * a handler.
 */

export interface PlannerWorld {
  tenantId: string;
  rootPath: string;
  branchPath: string;
  owner: AuthData;
  admin: AuthData;
  branchManager: AuthData;
  coach: AuthData;
  /** An Ops operator inside an Impersonation Session as the owner (the AuthData is the owner's, with the marker). */
  operatorAsOwner: AuthData;
  /** An Ops operator inside an Impersonation Session as the branch manager. */
  operatorAsBranchManager: AuthData;
}

const actingFor = {
  operatorUserID: "",
  operatorName: "Oscar Operator",
  grantID: "",
  grantScope: "academy",
  sessionID: "",
  special: false,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

const onBehalf = (member: AuthData): AuthData => ({
  ...member,
  actingFor: {
    ...actingFor,
    operatorUserID: newPublicId("user"),
    grantID: newPublicId("grant"),
    sessionID: newPublicId("event"),
  },
});

export function plannerWorld(label = "pl"): PlannerWorld {
  const tenantId = newPublicId("tenant");
  const rootPath = testSlug(label);
  const branchPath = `${rootPath}.north`;
  const owner = authAs({
    tenantID: tenantId,
    grants: [grant("owner", rootPath)],
    name: "Olivia Owner",
  });
  const branchManager = authAs({
    tenantID: tenantId,
    grants: [grant("branch_manager", branchPath)],
    name: "Bea Manager",
  });
  return {
    tenantId,
    rootPath,
    branchPath,
    owner,
    admin: authAs({
      tenantID: tenantId,
      grants: [grant("admin", rootPath)],
      name: "Adam Admin",
    }),
    branchManager,
    coach: authAs({
      tenantID: tenantId,
      grants: [grant("coach", `${branchPath}.u12`)],
      name: "Carl Coach",
    }),
    operatorAsOwner: onBehalf(owner),
    operatorAsBranchManager: onBehalf(branchManager),
  };
}

/** A plot, options and assumptions that pass every check (the brief's sample: 100 x 60 m, options A and B). */
export const SAMPLE = {
  name: "Al Ain North, new site",
  plot: { w: 100, d: 60, bearingDeg: 90 },
  evidence: { waitingList: 120, enquiries: 45, hireRequests: 12, period: "last month" },
  assumptions: {
    source: "Typed by the academy",
    currency: "AED",
    sessionMinutes: 60,
    membershipPerMonth: 35_000,
    lessonPricePerPlace: 6_000,
    hirePricePerHour: 12_000,
    scenarios: {
      base: { hoursBookedPercent: 60, placesFilledPercent: 70 },
      cautious: { hoursBookedPercent: 40, placesFilledPercent: 50 },
    },
    setUp: { A: 250_000_000, B: 420_000_000 },
  },
  options: [
    {
      key: "A",
      label: "Two pitches",
      spaces: [
        { kind: "football", name: "Main pitch", w: 60, d: 40, parts: 2 },
        { kind: "futsal", name: "Small pitch", w: 40, d: 20 },
      ],
    },
    {
      key: "B",
      label: "Pitch and padel",
      spaces: [
        { kind: "football", name: "Main pitch", w: 60, d: 40 },
        { kind: "padel", name: "Padel court", w: 20, d: 10 },
      ],
    },
  ],
};
