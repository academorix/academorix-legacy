import { resolvePermissions, type AcademorixPermission } from "@academorix/iam";

import {
  authorityCaller,
  requirePermission,
  toIamGrants,
} from "../../../../../../platform/service-kit/authz";
import type {
  AuthData,
  AuthorityPrincipal,
} from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import { APPROVAL_ROLES, VIEW_ACCESS_ROLES } from "../../approvals/functions/approvals";
import { AUDIT_READER_ROLES, OFFICIAL_ROLES } from "../../audit/functions/audit";

/*
 * Default-deny principal guards for this service (INSPECTION-WAVE-1 second check item 8; ACA-883, CTO
 * decision of 26 Nov). Three locks, all closed unless something says open:
 *
 *   1. `principalGuard` (lib/principal-guard.ts), mounted first: an authority principal reaches only an
 *      endpoint tagged `authority` or `personal`.
 *   2. `authorityCaller()`: only an authority principal reaches an Oversight endpoint; an academy
 *      member, an operator or a key answers `not_found`.
 *   3. This table: an exposed endpoint is served only when it is listed here, and only to the roles it
 *      lists (the contract's sections, `@academorix/oversight-api` fixture/base.ts ROLE_CAPABILITIES).
 *      A route missing from the table refuses everyone (`not_found`); a role missing from a route is
 *      `missing_permission`. route-guards.test.ts fails when an exposed endpoint here is untagged or
 *      unlisted.
 *
 * A route that changes what is recorded about people (ACA-878, CTO ruling 29 Nov) is gated on a
 * catalogue permission instead of a role list: it is listed in `OVERSIGHT_ROUTE_PERMISSIONS` (never in
 * both tables) and starts with `officialHolding("<name>", "<key>")`, which asks the key through the
 * standard helper (`requirePermission`, lib/authz.ts). Which roles hold the key is the catalogue's
 * answer (@academorix/iam oversight.ts), never a role name here.
 */

/** Officials with the `overview` or `wall` section (the call centre and the auditor have neither). */
const FIGURES_ROLES = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "safeguarding_lead",
  "analyst",
  "technical_director",
] as const satisfies readonly (typeof OFFICIAL_ROLES)[number][];

/**
 * Video and voice answers (ACA-878): the roles that plan, record or review a visit read the setting.
 * Changing it is gated on `oversight.answers.settings` and recording on `oversight.answers.permit`
 * (OVERSIGHT_ROUTE_PERMISSIONS).
 */
const ANSWER_MEDIA_READER_ROLES = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "technical_director",
] as const satisfies readonly (typeof OFFICIAL_ROLES)[number][];

/**
 * The authority map's tiles (ACA-890): the roles with the contract's `map` section. The technical
 * director, the call centre and the auditor have no map.
 */
const MAP_ROLES = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "safeguarding_lead",
  "analyst",
] as const satisfies readonly (typeof OFFICIAL_ROLES)[number][];

/** Every exposed endpoint of this service and the roles it serves. Nothing else is served. */
export const OVERSIGHT_ROUTE_ROLES: Readonly<Record<string, readonly string[]>> = {
  getOversightFigures: FIGURES_ROLES,
  listAuditEntries: AUDIT_READER_ROLES,
  getAnswerMediaSettings: ANSWER_MEDIA_READER_ROLES,
  // The device key (ACA-860): the caller's own, for the role that carries out visits (`conductInspections`).
  getInspectorDeviceKey: ["inspector"],
  getOversightMapTiles: MAP_ROLES,
  getOversightMapTileStyle: MAP_ROLES,
  getOversightMapTile: MAP_ROLES,
  getOversightMapTileSprite: MAP_ROLES,
  getOversightMapTileGlyphs: MAP_ROLES,
  // The approvals engine (ACA-1539): the roles with the contract's `approvals` section; the rules and
  // every approval are the chairman's and the head of licensing's (`viewAccess`). Each route still
  // checks what the caller may see of the record (section and reach) and answers `not_found` for the rest.
  listApprovalRules: VIEW_ACCESS_ROLES,
  listApprovals: APPROVAL_ROLES,
  getApproval: APPROVAL_ROLES,
  decideApproval: APPROVAL_ROLES,
  withdrawApproval: APPROVAL_ROLES,
};

/**
 * Every exposed endpoint gated on a catalogue permission, and the key (ACA-878). An official holds a
 * key only through their authority role's bundle; an academy role never does. One key per write (CTO
 * ruling 29 Nov), so each write stays with the one role that held it before.
 */
export const OVERSIGHT_ROUTE_PERMISSIONS = {
  setAnswerMediaSettings: "oversight.answers.settings",
  permitAnswerRecording: "oversight.answers.permit",
} as const satisfies Readonly<Record<string, AcademorixPermission>>;

export type PermissionRoute = keyof typeof OVERSIGHT_ROUTE_PERMISSIONS;

export type RouteRefusal = "not_found" | "missing_permission";

/** Pure rule, for tests: why a call to `route` is refused, or null when it is served. */
export function routeRefusal(
  route: string,
  a: Pick<AuthData, "principal"> & { authority?: Pick<AuthorityPrincipal, "role"> | null },
): RouteRefusal | null {
  if (a.principal !== "authority" || !a.authority) return "not_found";
  if (!Object.prototype.hasOwnProperty.call(OVERSIGHT_ROUTE_ROLES, route)) return "not_found";
  const roles = OVERSIGHT_ROUTE_ROLES[route]!;
  if (!(OFFICIAL_ROLES as readonly string[]).includes(a.authority.role))
    return "missing_permission";
  return roles.includes(a.authority.role) ? null : "missing_permission";
}

/** The calling official for `route`, or the refusal: `not_found` or `missing_permission`. */
export function officialFor(route: string): AuthData & { authority: AuthorityPrincipal } {
  const a = authorityCaller();
  const refused = routeRefusal(route, a);
  if (refused === "not_found") throw coded.notFound("oversight_not_found", "not found");
  if (refused === "missing_permission")
    throw coded.permissionDenied("missing_permission", "your role cannot use this");
  return a;
}

/**
 * Pure rule, for tests: why a call to a permission-gated `route` is refused, or null when it is served.
 * The answer is what `requirePermission` asks (the caller's grants through `toIamGrants`): an official's
 * come from their role's bundle; anyone who is not an authority principal is `not_found`.
 */
export function routePermissionRefusal(
  route: string,
  a: Pick<AuthData, "userID" | "grants" | "principal" | "authority">,
): RouteRefusal | null {
  if (a.principal !== "authority" || !a.authority) return "not_found";
  const permission = Object.entries(OVERSIGHT_ROUTE_PERMISSIONS).find(([r]) => r === route)?.[1];
  if (!permission) return "not_found";
  return resolvePermissions(toIamGrants(a), null).has(permission) ? null : "missing_permission";
}

/**
 * The calling official for a permission-gated `route`, or the refusal: `not_found` for anyone who is not
 * an official (or a route and key that do not match the table), `missing_permission` without the key.
 */
export function officialHolding(
  route: PermissionRoute,
  permission: AcademorixPermission,
): AuthData & { authority: AuthorityPrincipal } {
  const a = authorityCaller();
  if (OVERSIGHT_ROUTE_PERMISSIONS[route] !== permission)
    throw coded.notFound("oversight_not_found", "not found");
  requirePermission(a, permission, null);
  return a;
}
