import { newPublicId } from "@academorix/db";

import type { AuthData } from "../../../../platform/service-kit/auth-data";

/*
 * Test helpers: the AuthData the authHandler would build for an Oversight official (an authority
 * principal: no tenant, no grants, no scope). Built here for tests only, never from request input.
 */

/** A fresh authority id (`aut_…`). */
export const newAuthorityId = (): string => newPublicId("authority");

export function officialAs(opts: {
  authorityID: string;
  role?: string;
  allReach?: boolean;
  officeIDs?: string[];
  areaIDs?: string[];
  sports?: string[] | null;
}): AuthData {
  return {
    userID: newPublicId("user"),
    displayName: "Test Official",
    personID: null,
    method: "bearer",
    sessionID: null,
    tenantID: null,
    activeScopePath: null,
    grants: [],
    grantedPaths: [],
    permissions: [],
    grantsVersion: 1,
    principal: "authority",
    authority: {
      authorityID: opts.authorityID,
      role: opts.role ?? "head_of_licensing",
      admin: false,
      allReach: opts.allReach ?? true,
      officeIDs: opts.officeIDs ?? [],
      areaIDs: opts.areaIDs ?? [],
      sports: opts.sports ?? null,
    },
    realm: { kind: "authority", id: opts.authorityID },
    secondFactorAt: null,
  };
}
