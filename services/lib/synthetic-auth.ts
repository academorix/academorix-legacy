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
  /** The server actor's fixed label (`actorLabel`): "Calendar sync". Never a person's name. */
  name?: string;
  /** The academy is read-only (its trial ended without a plan). */
  readOnly?: boolean;
  /** A platform operator suspended the academy. */
  suspended?: boolean;
  /** A Platform Operator (tests only until spec 046 wires the roster). */
  operator?: boolean;
}): AuthData {
  const grants = opts.grants ?? [];
  const userID = opts.userID ?? newPublicId("user");
  // AuthData carries ids only (ACA-2952): a server actor's fixed label rides as `actorLabel` (lib/
  // caller-name.ts reads it first). A real member's id with no label keeps the name identity holds.
  const label = opts.name ?? (opts.userID ? undefined : "Test User");
  return {
    userID,
    ...(label !== undefined ? { actorLabel: label } : {}),
    personID: null,
    method: "bearer",
    sessionRef: null,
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

/** The label a synthetic AuthData was made with (tests); "" when it has none. */
export const syntheticName = (a: Pick<AuthData, "actorLabel">): string => a.actorLabel ?? "";
