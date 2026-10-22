import { newPublicId } from "@academorix/db";

import type { AuthData, GrantData } from "./auth-data";

/*
 * AuthData built by the server itself — for tests and for local-only orchestration (the dev
 * seed) that call endpoints through `~encore/clients` with an explicit `authData`. Never built
 * from request input.
 */

export function grant(role: string, scopePath: string): GrantData {
  return {
    id: newPublicId("grant"),
    role,
    permission: null,
    scopePath,
    conditions: [],
    startsAt: null,
    expiresAt: null,
  };
}

export function authAs(opts: {
  tenantID: string | null;
  grants?: GrantData[];
  userID?: string;
  name?: string;
  /** The academy is read-only (its trial ended without a plan). */
  readOnly?: boolean;
  /** A platform operator suspended the academy. */
  suspended?: boolean;
  /** A Platform Operator (tests only until spec 046 wires the roster). */
  operator?: boolean;
}): AuthData {
  const grants = opts.grants ?? [];
  return {
    userID: opts.userID ?? newPublicId("user"),
    displayName: opts.name ?? "Test User",
    personID: null,
    method: "bearer",
    sessionID: null,
    tenantID: opts.tenantID,
    activeScopePath: null,
    grants,
    grantedPaths: [...new Set(grants.map((g) => g.scopePath))],
    permissions: [],
    grantsVersion: 1,
    tenantReadOnly: opts.readOnly ?? false,
    ...(opts.suspended ? { tenantStatus: "suspended" as const } : {}),
    ...(opts.operator ? { operator: true } : {}),
  };
}
