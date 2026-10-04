import {
  effectivePasswordPolicy,
  effectiveSessionMaxAgeHours,
  type AcademySecurityValues,
  type PasswordPolicy,
} from "@academorix/identity";
import { toPublicId } from "@academorix/db";

import { activeMembershipsOf } from "./membership-store";

/*
 * The member's academies' security values (spec 044 Requirement 5.8 / 7.5): the strictest
 * password minimum and the shortest session lifetime across every active membership.
 *
 * The values are the settings framework's (spec 049) Stricter-Only Keys, declared in
 * `./settings.ts`. Until 049 lands there is no store: every academy answers the Platform
 * Minimum, so the effective rule IS the platform rule — callers already go through the
 * strictest-of path and nothing changes for them when the store arrives.
 */

/**
 * The Effective Values of the `security.*` keys for each tenant (`ten_…`); a tenant with no
 * academy override is absent from the map.
 */
// INTEGRATION(049): replace with the batch read from `services/lib/settings-client.ts`
// (`effectiveValues(tenantIds, ["security.password.minLength", "security.password.breachCheck",
// "security.session.maxAgeHours"])`) — keys and comparators are declared in ./settings.ts.
export async function academySecurityValues(
  tenantIds: readonly string[],
): Promise<Map<string, AcademySecurityValues>> {
  void tenantIds;
  return new Map();
}

/** The values of every academy `userUuid` (Better Auth's user id) is an active member of. */
export async function memberSecurityValues(userUuid: string): Promise<AcademySecurityValues[]> {
  const memberships = await activeMembershipsOf(toPublicId("user", userUuid));
  if (!memberships.length) return [];
  const byTenant = await academySecurityValues(memberships.map((m) => m.tenantId));
  return [...byTenant.values()];
}

/** The password rule for an account (no account yet = the Platform Minimum). */
export async function passwordPolicyFor(userUuid: string | null): Promise<PasswordPolicy> {
  return effectivePasswordPolicy(userUuid ? await memberSecurityValues(userUuid) : []);
}

const SESSION_CAP_TTL_MS = 5 * 60_000;
const sessionCaps = new Map<string, { at: number; hours: number }>();

/**
 * The longest a session of this account may live, in hours (platform maximum by default).
 * Read on every session-authenticated request, so kept in-process for 5 minutes per account.
 */
export async function sessionMaxAgeHoursFor(userUuid: string): Promise<number> {
  const hit = sessionCaps.get(userUuid);
  if (hit && Date.now() - hit.at < SESSION_CAP_TTL_MS) return hit.hours;
  const hours = effectiveSessionMaxAgeHours(await memberSecurityValues(userUuid));
  if (sessionCaps.size > 10_000) sessionCaps.clear();
  sessionCaps.set(userUuid, { at: Date.now(), hours });
  return hours;
}
