import {
  effectivePasswordPolicy,
  effectiveSessionMaxAgeHours,
  type AcademySecurityValues,
  type PasswordPolicy,
} from "@academorix/identity";
import { toPublicId } from "@academorix/db";
import log from "encore.dev/log";
import { settings } from "~encore/clients";

import { activeMembershipsOf } from "./membership-store";

/*
 * The member's academies' security values (spec 044 Requirement 5.8 / 7.5): the strictest
 * password minimum and the shortest session lifetime across every active membership.
 *
 * The values are the settings framework's (spec 049) Stricter-Only Keys, declared in
 * `./settings.ts`; the Settings Service already clamps an academy value to the platform's, and
 * `effectivePasswordPolicy` / `effectiveSessionMaxAgeHours` keep the Platform Minimum as the
 * floor again (defence in depth).
 *
 * This is the batch Effective-Values read of spec 049 Req 11 (`settings.tenantValuesInternal`):
 * one call for every membership, outside any tenant AuthData. It is made here rather than in
 * `services/lib/settings-client.ts` because Encore only lets a service make the call.
 */

const KEYS = {
  minLength: "security.password.minLength",
  breachCheck: "security.password.breachCheck",
  sessionMaxAgeHours: "security.session.maxAgeHours",
} as const;

/** The Effective Values of the `security.*` keys for each tenant (`ten_…`). */
export async function academySecurityValues(
  tenantIds: readonly string[],
): Promise<Map<string, AcademySecurityValues>> {
  if (!tenantIds.length) return new Map();
  let tenants: { tenantId: string; entries: { key: string; value: unknown }[] }[];
  try {
    ({ tenants } = await settings.tenantValuesInternal({
      tenantIds: [...tenantIds],
      keys: Object.values(KEYS),
    }));
  } catch (e) {
    // Settings unavailable: the Platform Minimum still applies (never weaker than the floor).
    log.warn("security settings unavailable; platform minimum applies", { error: String(e) });
    return new Map();
  }
  const out = new Map<string, AcademySecurityValues>();
  for (const t of tenants) {
    const v = new Map(t.entries.map((e) => [e.key, e.value]));
    out.set(t.tenantId, {
      minLength: v.get(KEYS.minLength) as number | null,
      breachCheck: v.get(KEYS.breachCheck) as boolean | null,
      sessionMaxAgeHours: v.get(KEYS.sessionMaxAgeHours) as number | null,
    });
  }
  return out;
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
