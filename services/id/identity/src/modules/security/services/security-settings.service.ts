import {
  effectivePasswordPolicy,
  effectiveSessionMaxAgeHours,
  type AcademySecurityValues,
  type PasswordPolicy,
} from "@academorix/identity";
import { toPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { activeMembershipsOf } from "../../identity/services/membership-store.service";

/*
 * The member's academies' security values (spec 044 Requirement 5.8 / 7.5): the strictest
 * password minimum and the shortest session lifetime across every active membership.
 *
 * The values are the settings framework's (spec 049) Stricter-Only Keys, declared in
 * `./settings.ts` and edited on Settings → Security; identity reads them through the Settings
 * Service's internal academy read. While the Settings Service can't answer, an academy answers
 * the last values this process read for it (up to a day old), and only an academy never read
 * answers the Platform Minimum (the rule that applied before any academy tightened it).
 */

const KEYS = {
  minLength: "security.password.minLength",
  breachCheck: "security.password.breachCheck",
  sessionMaxAgeHours: "security.session.maxAgeHours",
} as const;

const LAST_KNOWN_TTL_MS = 24 * 3_600_000;
const lastKnown = new Map<string, { at: number; values: AcademySecurityValues }>();

/** The Effective Values of the `security.*` keys for each tenant (`ten_…`). */
export async function academySecurityValues(
  tenantIds: readonly string[],
): Promise<Map<string, AcademySecurityValues>> {
  const out = new Map<string, AcademySecurityValues>();
  try {
    for (let i = 0; i < tenantIds.length; i += 50) {
      const r = await settings.tenantValues({
        tenantIds: tenantIds.slice(i, i + 50),
        keys: Object.values(KEYS),
      });
      for (const t of r.tenants) {
        const values: AcademySecurityValues = {
          minLength: t.values[KEYS.minLength] as number | null,
          breachCheck: t.values[KEYS.breachCheck] as boolean | null,
          sessionMaxAgeHours: t.values[KEYS.sessionMaxAgeHours] as number | null,
        };
        out.set(t.tenantId, values);
        if (lastKnown.size > 10_000) lastKnown.clear();
        lastKnown.set(t.tenantId, { at: Date.now(), values });
      }
    }
  } catch (e) {
    warn("academy security values unavailable; last known values or the platform minimum apply", {
      error: e instanceof Error ? e.message : String(e),
    });
    const stale = new Map<string, AcademySecurityValues>();
    for (const id of tenantIds) {
      const hit = lastKnown.get(id);
      if (hit && Date.now() - hit.at < LAST_KNOWN_TTL_MS) stale.set(id, hit.values);
    }
    return stale;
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

const academyCaps = new Map<string, { at: number; hours: number }>();

/**
 * One academy's own session lifetime in hours (its `security.session.maxAgeHours`, else the
 * platform maximum), judged only while it is the academy in use (realm-entry-rule.ts, ACA-2778), so
 * it no longer ends the session in the person's other academies. Kept in-process for 5 minutes.
 *
 * @param tenantId - The academy (ten_…).
 * @returns The lifetime in hours.
 */
export async function academySessionMaxAgeHours(tenantId: string): Promise<number> {
  const hit = academyCaps.get(tenantId);
  if (hit && Date.now() - hit.at < SESSION_CAP_TTL_MS) return hit.hours;
  const values = (await academySecurityValues([tenantId])).get(tenantId);
  const hours = effectiveSessionMaxAgeHours(values ? [values] : []);
  if (academyCaps.size > 10_000) academyCaps.clear();
  academyCaps.set(tenantId, { at: Date.now(), hours });
  return hours;
}
