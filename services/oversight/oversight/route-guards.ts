import { authorityCaller } from "../../lib/authz";
import type { AuthData, AuthorityPrincipal } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import { AUDIT_READER_ROLES, OFFICIAL_ROLES } from "./audit";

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
 * Video and voice answers (ACA-878): the roles that plan, record or review a visit read the setting;
 * only the head of licensing changes it (`manageSettings` in the contract's role table); only an
 * inspector (`conductInspections`) records.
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
  setAnswerMediaSettings: ["head_of_licensing"],
  permitAnswerRecording: ["inspector"],
  // The device key (ACA-860): the caller's own, for the role that carries out visits (`conductInspections`).
  getInspectorDeviceKey: ["inspector"],
  getOversightMapTiles: MAP_ROLES,
  getOversightMapTileStyle: MAP_ROLES,
  getOversightMapTile: MAP_ROLES,
  getOversightMapTileSprite: MAP_ROLES,
  getOversightMapTileGlyphs: MAP_ROLES,
};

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
